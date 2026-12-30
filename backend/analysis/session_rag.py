"""
session_rag.py — Dual-collection RAG manager for Nova interview sessions.

Each interview session gets TWO ChromaDB collections:

    {session_id}_resume   — chunks of the candidate's resume
    {session_id}_jd       — chunks of the target job description

Both are embedded with all-MiniLM-L6-v2 (384-dim, CPU) and searched with
cosine similarity. Retrieval merges results across both collections so a
question about "Kubernetes" can be grounded simultaneously in what the JD
requires and what the resume claims.

This module is also the SINGLE OWNER of the embedding model and ChromaDB
client singletons (resume_rag.py delegates here), guaranteeing the ~80MB
transformer is loaded exactly once per process.

Public API:
    get_embedding_model()          -> SentenceTransformer (lazy singleton)
    get_chroma_client()            -> chromadb.Client   (lazy singleton)
    SessionRAG(session_id)
        .index(resume_text, jd_text)
        .retrieve(query, top_k=3)  -> [{"id", "text", "section", "source", "distance"}]
"""

from typing import Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Lazy singletons — loaded on first use, not at import time, so importing
# this module stays cheap and failures surface where they're handled.
# ---------------------------------------------------------------------------
_embedding_model = None
_chroma_client = None


def get_embedding_model():
    """Load all-MiniLM-L6-v2 once (~80MB download on first ever run)."""
    global _embedding_model
    if _embedding_model is None:
        from sentence_transformers import SentenceTransformer
        _embedding_model = SentenceTransformer("all-MiniLM-L6-v2")
        print("[SessionRAG] [OK] Loaded sentence-transformers: all-MiniLM-L6-v2")
    return _embedding_model


def get_chroma_client():
    """In-process ChromaDB client (no server needed), telemetry disabled."""
    global _chroma_client
    if _chroma_client is None:
        import chromadb
        try:
            from chromadb.config import Settings
            _chroma_client = chromadb.Client(Settings(anonymized_telemetry=False))
        except Exception:
            _chroma_client = chromadb.Client()
        print("[SessionRAG] [OK] ChromaDB ephemeral client ready")
    return _chroma_client


# Shared heading-aware chunker (pure text processing, no heavy deps).
from analysis.chunking import chunk_resume  # noqa: E402


class SessionRAG:
    """
    Dual-collection retrieval for one interview session.

    Lifecycle:
        rag = SessionRAG("sess_abc123")
        rag.index(resume_text, jd_text)
        hits = rag.retrieve("Kubernetes deployment experience", top_k=3)
    """

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.resume_collection = None
        self.jd_collection = None
        self.resume_chunks: List[Dict] = []
        self.jd_chunks: List[Dict] = []

    # ------------------------------------------------------------------
    # INDEXING
    # ------------------------------------------------------------------

    def index(self, resume_text: str, jd_text: str) -> None:
        """
        Chunk → embed → store BOTH documents into their own collections.
        Empty/missing JD text simply skips the JD collection.
        """
        model = get_embedding_model()
        client = get_chroma_client()

        # Chunk records carry their collection id so questions can cite
        # exact sources later (report traceability).
        self.resume_chunks = [
            {"id": f"resume_{i}", "section": c["section"], "text": c["text"]}
            for i, c in enumerate(chunk_resume(resume_text or ""))
        ]
        self.jd_chunks = [  # same chunker works for JDs
            {"id": f"jd_{i}", "section": c["section"], "text": c["text"]}
            for i, c in enumerate(chunk_resume(jd_text or ""))
        ]

        if self.resume_chunks:
            self.resume_collection = self._index_document(
                client, model,
                collection_name=f"{self.session_id}_resume",
                chunks=self.resume_chunks,
            )
        if self.jd_chunks:
            self.jd_collection = self._index_document(
                client, model,
                collection_name=f"{self.session_id}_jd",
                chunks=self.jd_chunks,
            )

        print(
            f"[SessionRAG] Indexed session '{self.session_id}': "
            f"{len(self.resume_chunks)} resume chunks, "
            f"{len(self.jd_chunks)} JD chunks"
        )

    @staticmethod
    def _index_document(client, model, collection_name: str, chunks: List[Dict]):
        """Create a fresh collection and add embedded chunks with metadata."""
        try:
            client.delete_collection(name=collection_name)
        except Exception:
            pass  # didn't exist yet — fine

        collection = client.create_collection(
            name=collection_name,
            metadata={"hnsw:space": "cosine"},
        )

        texts = [c["text"] for c in chunks]
        embeddings = model.encode(texts).tolist()
        source = collection_name.rsplit("_", 1)[-1]  # "resume" | "jd"

        collection.add(
            ids=[c["id"] for c in chunks],
            documents=texts,
            embeddings=embeddings,
            metadatas=[{"source": source, "section": c["section"]} for c in chunks],
        )
        return collection

    # ------------------------------------------------------------------
    # RETRIEVAL
    # ------------------------------------------------------------------

    def retrieve(self, query: str, top_k: int = 3) -> List[Dict]:
        """
        Search both collections, merge by cosine distance, return top_k hits.

        Each hit: {"id", "text", "section", "source", "distance"}
        Lower distance = more similar (ChromaDB cosine distance).
        """
        model = get_embedding_model()
        query_emb = model.encode([query]).tolist()

        merged: List[Dict] = []

        for collection, chunks in (
            (self.resume_collection, self.resume_chunks),
            (self.jd_collection, self.jd_chunks),
        ):
            if collection is None or not chunks:
                continue
            n_results = min(top_k, len(chunks))
            results = collection.query(query_embeddings=query_emb, n_results=n_results)

            docs = results.get("documents", [[]])[0]
            metas = results.get("metadatas", [[]])[0]
            ids = results.get("ids", [[]])[0]
            dists = results.get("distances", [[]])[0]

            for doc, meta, cid, dist in zip(docs, metas, ids, dists):
                merged.append({
                    "id": cid,
                    "text": doc,
                    "section": meta.get("section", ""),
                    "source": meta.get("source", "resume"),
                    "distance": float(dist),
                })

        merged.sort(key=lambda h: h["distance"])
        return merged[:top_k]

    def get_chunk(self, chunk_id: str) -> Optional[Dict]:
        """Look up a stored chunk record by id (for report traceability)."""
        for chunk in self.resume_chunks + self.jd_chunks:
            if chunk["id"] == chunk_id:
                return chunk
        return None

    # ------------------------------------------------------------------
    # GROUNDING CONFIDENCE
    # ------------------------------------------------------------------

    @staticmethod
    def grounding_quality(hits: List[Dict]) -> str:
        """
        Classify retrieval quality for a question's grounding:
          "strong" — best hit is close to the query
          "weak"   — nothing really matched; LLM must stay conservative
        Threshold tuned empirically for MiniLM cosine distance.
        """
        if not hits:
            return "none"
        best = min(h["distance"] for h in hits)
        if best <= 0.75:
            return "strong"
        if best <= 0.95:
            return "moderate"
        return "weak"

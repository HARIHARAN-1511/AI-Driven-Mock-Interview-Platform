"""
resume_rag.py — Legacy single-resume RAG pipeline (kept for backward
compatibility with the original /generate-questions flow).

The heavy singletons (SentenceTransformer + ChromaDB client) are now OWNED
by session_rag.py and loaded lazily on first use — this module delegates to
them so the process never holds two copies of the ~80MB model.

The chunker itself lives in chunking.py, shared by both RAG implementations.

Public API (unchanged):
    get_or_create_rag(resume_text, session_id="") -> ResumeRAG
    ResumeRAG(session_id).index(text) / .retrieve(query, top_k)
    chunk_resume(text)   # re-exported from analysis.chunking
"""

import hashlib
from typing import Dict, List

from analysis.chunking import chunk_resume  # noqa: F401  (re-exported)
from analysis.session_rag import get_chroma_client, get_embedding_model

# ---------------------------------------------------------------------------
# SESSION CACHE — one ResumeRAG per resume content hash; re-uploads reuse
# their existing collection without re-embedding.
# ---------------------------------------------------------------------------
_rag_sessions: Dict[str, "ResumeRAG"] = {}


def _make_session_id(resume_text: str) -> str:
    """Deterministic session id from resume content (MD5 prefix)."""
    return "resume_" + hashlib.md5(resume_text.encode("utf-8")).hexdigest()[:16]


def get_or_create_rag(resume_text: str, session_id: str = "") -> "ResumeRAG":
    """Get a cached RAG instance for this resume, or index a new one."""
    if not session_id:
        session_id = _make_session_id(resume_text)

    if session_id in _rag_sessions:
        print(f"[RAG] Reusing existing session: {session_id}")
        return _rag_sessions[session_id]

    rag = ResumeRAG(session_id=session_id)
    rag.index(resume_text)
    _rag_sessions[session_id] = rag
    print(f"[RAG] Created new session: {session_id}")
    return rag


class ResumeRAG:
    """
    Single-document RAG pipeline.

    Lifecycle:
        rag = ResumeRAG(session_id="resume_abc123")
        rag.index(resume_text)
        chunks = rag.retrieve("Python ML projects", top_k=3)
    """

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.collection = None
        self.chunks: List[Dict[str, str]] = []

    def index(self, resume_text: str) -> None:
        """Chunk → embed → store the resume into its own collection."""
        self.chunks = chunk_resume(resume_text or "")
        print(f"[RAG] Created {len(self.chunks)} chunks from resume")

        client = get_chroma_client()
        try:
            client.delete_collection(name=self.session_id)
        except Exception:
            pass  # didn't exist yet — fine

        self.collection = client.create_collection(
            name=self.session_id,
            metadata={"hnsw:space": "cosine"},
        )

        texts = [c["text"] for c in self.chunks]
        embeddings = get_embedding_model().encode(texts).tolist()

        self.collection.add(
            ids=[f"chunk_{i}" for i in range(len(self.chunks))],
            documents=texts,
            embeddings=embeddings,
            metadatas=[{"section": c["section"]} for c in self.chunks],
        )
        print(f"[RAG] Indexed {len(self.chunks)} chunks into '{self.session_id}'")

    def retrieve(self, query: str, top_k: int = 3) -> List[str]:
        """Embed the query and return the top-k most similar chunk texts."""
        if not self.collection or not self.chunks:
            raise RuntimeError("RAG not initialized — call index() first")

        query_embedding = get_embedding_model().encode([query]).tolist()
        n_results = min(top_k, len(self.chunks))

        results = self.collection.query(query_embeddings=query_embedding,
                                        n_results=n_results)
        retrieved = results["documents"][0] if results["documents"] else []

        print(f'[RAG] Query: "{query}"')
        for i, chunk in enumerate(retrieved, 1):
            preview = chunk[:100].replace("\n", " ") + ("..." if len(chunk) > 100 else "")
            print(f"[RAG] Retrieved chunk {i}: \"{preview}\"")

        return retrieved

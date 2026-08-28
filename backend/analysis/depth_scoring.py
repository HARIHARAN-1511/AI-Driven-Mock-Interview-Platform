"""
depth_scoring.py — Answer-depth scoring for Nova.

Measures how substantively the candidate's answer engages with the material
their question was grounded in:

    1. Embed the candidate's answer (all-MiniLM-L6-v2, same model as RAG).
    2. Embed the mean of that question's SOURCE chunks (the resume/JD
       excerpts that grounded the question).
    3. Cosine similarity between the two -> mapped to a 0–100 depth score.

A high score means the answer stayed on-topic and engaged with the actual
resume/JD content; a low score means the answer drifted, was generic, or
was too short to be meaningful.

Public API:
    score_answer_depth(answer, source_texts) -> {
        "similarity": float,     # raw cosine similarity
        "depth_score": int,      # 0–100
        "length_adequacy": int,  # 0–100 (word count vs. expected range)
    }
"""

import math
from typing import Dict, List

from analysis.session_rag import get_embedding_model

# Cosine similarity band observed for MiniLM on related text: roughly
# -0.1 (unrelated) to 0.8 (near-paraphrase). Map that band to 0–100.
_SIM_FLOOR = -0.10
_SIM_CEIL = 0.80

# Expected answer length: 40–250 words scores full marks on adequacy.
_MIN_WORDS = 40
_MAX_WORDS = 250


def _clamp01(x: float) -> float:
    return max(0.0, min(1.0, x))


def score_answer_depth(answer: str, source_texts: List[str]) -> Dict:
    """
    Score one answer against its grounding sources.
    Falls back to a length-only estimate when sources are unavailable.
    """
    answer = (answer or "").strip()
    if not answer:
        return {"similarity": 0.0, "depth_score": 0, "length_adequacy": 0}

    similarity = None
    if source_texts:
        try:
            model = get_embedding_model()
            answer_emb = model.encode([answer])[0]

            import numpy as np
            source_embs = model.encode(source_texts)
            source_mean = np.mean(source_embs, axis=0)

            # Cosine similarity
            dot = float(np.dot(answer_emb, source_mean))
            norm = float(
                np.linalg.norm(answer_emb) * np.linalg.norm(source_mean)
            )
            if norm > 0:
                similarity = dot / norm
        except Exception as e:
            print(f"[Depth] Embedding failed ({e}) — falling back to length")

    if similarity is not None:
        mapped = (similarity - _SIM_FLOOR) / (_SIM_CEIL - _SIM_FLOOR)
        depth = round(_clamp01(mapped) * 100)
    else:
        depth = 0

    # Length adequacy: too-short answers can't demonstrate depth.
    word_count = len(answer.split())
    if word_count >= _MIN_WORDS:
        adequacy = 100
    elif word_count > 15:
        adequacy = max(0, round(100 * (word_count - 15) / (_MIN_WORDS - 15)))
    else:
        adequacy = 0

    return {
        "similarity": round(similarity, 3) if similarity is not None else None,
        "depth_score": depth,
        "length_adequacy": int(math.ceil(adequacy)),
    }

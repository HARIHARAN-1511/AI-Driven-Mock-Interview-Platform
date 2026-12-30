"""
chunking.py — Document chunking for Nova's RAG pipeline.

Pure text-processing, no heavy dependencies:

    1. HEADING SPLIT  — detect resume/JD section headings ("Experience",
       "Skills", "Projects", ...) and split on them.
    2. SLIDING WINDOW — sub-chunk any oversized section into overlapping
       ~400-char windows so long sections stay retrievable without losing
       boundary context.

Used by BOTH the legacy ResumeRAG pipeline and the new dual-collection
SessionRAG — lives in its own module so neither RAG implementation needs
to import the other (avoids circular imports and duplicate model loads).

Public API:
    chunk_resume(text) -> [{"section": str, "text": str}, ...]
"""

import re
from typing import Dict, List, Tuple

# ---------------------------------------------------------------------------
# SECTION HEADING PATTERNS — common resume/JD headings (case-insensitive)
# ---------------------------------------------------------------------------
_SECTION_HEADINGS = [
    r"summary", r"objective", r"profile",
    r"experience", r"work\s*experience", r"professional\s*experience",
    r"employment", r"work\s*history",
    r"education", r"academic",
    r"skills?", r"technical\s*skills", r"core\s*competencies",
    r"requirements?", r"responsibilities", r"qualifications?",
    r"what\s+you.ll\s+do", r"who\s+we.re\s+looking\s+for", r"about\s+(?:us|the\s+role)",
    r"projects", r"personal\s*projects", r"key\s*projects",
    r"certifications?", r"licenses?",
    r"publications?", r"research",
    r"awards?", r"honors?", r"achievements?",
    r"volunteer", r"extracurricular",
    r"languages?", r"interests?", r"hobbies",
    r"references?",
]

_HEADING_PATTERN = re.compile(
    r"^\s*(?:" + "|".join(_SECTION_HEADINGS) + r")\s*:?\s*$",
    re.IGNORECASE | re.MULTILINE,
)


def _split_by_headings(text: str) -> List[Tuple[str, str]]:
    """
    Split text into (section_name, section_body) pairs via heading detection.
    Falls back to a single "Full Document" chunk when < 2 headings are found.
    """
    matches = list(_HEADING_PATTERN.finditer(text))

    if len(matches) < 2:
        return [("Full Document", text.strip())]

    sections: List[Tuple[str, str]] = []

    # Text before the first heading (name / contact info)
    preamble = text[: matches[0].start()].strip()
    if preamble:
        sections.append(("Contact / Header", preamble))

    for i, match in enumerate(matches):
        heading_name = match.group().strip().rstrip(":").strip()
        start = match.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        body = text[start:end].strip()
        if body:
            sections.append((heading_name, body))

    return sections


def _sliding_window_chunk(
    text: str,
    section_name: str = "",
    window_size: int = 400,
    overlap: int = 100,
) -> List[Tuple[str, str]]:
    """
    Split a long block into overlapping windows (~window_size chars each,
    ~overlap chars shared between consecutive windows).
    """
    chunks: List[Tuple[str, str]] = []
    start = 0
    part = 1

    while start < len(text):
        end = start + window_size
        chunk_text = text[start:end].strip()
        if chunk_text:
            label = f"{section_name} (part {part})" if section_name else f"Part {part}"
            chunks.append((label, chunk_text))
            part += 1
        start += window_size - overlap

    return chunks


def chunk_resume(
    text: str,
    max_chunk_chars: int = 500,
    window_size: int = 400,
    overlap: int = 100,
) -> List[Dict[str, str]]:
    """
    Full chunking pipeline:
      1. Heading-based splitting.
      2. Sliding-window sub-chunking for oversized sections.

    Returns [{"section": "...", "text": "..."}, ...]
    """
    if not (text or "").strip():
        return []

    sections = _split_by_headings(text)

    final_chunks: List[Dict[str, str]] = []
    for section_name, body in sections:
        if len(body) <= max_chunk_chars:
            final_chunks.append({"section": section_name, "text": body})
        else:
            for label, chunk_text in _sliding_window_chunk(
                body,
                section_name=section_name,
                window_size=window_size,
                overlap=overlap,
            ):
                final_chunks.append({"section": label, "text": chunk_text})

    return final_chunks

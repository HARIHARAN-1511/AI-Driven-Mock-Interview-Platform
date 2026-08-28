"""
audio_analysis.py — Delivery & hesitation analysis for Nova.

The browser owns sample-accurate timing: while the candidate speaks, the
frontend tracks RMS silence via the Web Audio AnalyserNode and records
structured pause events:

    pauses: [{"offset_sec": 4.2, "duration_sec": 2.8}, ...]

(offset measured from the start of that answer)

This module aggregates those events into per-answer delivery metrics and
detects speech RESTARTS from the transcript ("I built— I designed..."),
which plain silence tracking misses.

Public API:
    analyze_delivery(pauses, transcript, duration_sec) -> {
        "pause_count", "total_silence_sec", "longest_pause_sec",
        "silence_ratio", "hesitations", "restarts",
        "hesitation_score", "words_per_minute"
    }

hesitation_score: 0–100, HIGHER = MORE hesitant.
"""

import re
from typing import Dict, List, Optional

# A pause >= this many seconds is flagged as a "stuck" moment.
HESITATION_THRESHOLD_SEC = 3.0


def _normalize_pauses(pauses: List[Dict]) -> List[Dict]:
    """Coerce raw pause dicts into floats, dropping malformed entries."""
    clean = []
    for p in pauses or []:
        try:
            offset = float(p.get("offset_sec", 0))
            duration = float(p.get("duration_sec", 0))
        except (TypeError, ValueError):
            continue
        if duration > 0.2:  # ignore sub-200ms blips (natural inter-word gaps)
            clean.append({"offset_sec": offset, "duration_sec": duration})
    return clean


def detect_restarts(transcript: str, window_words: int = 14) -> int:
    """
    Count speech restarts: the same 2-word opening repeated a second time
    within a short window — the verbal signature of "let me start over".
    """
    if not transcript:
        return 0
    words = re.findall(r"[a-zA-Z']+", transcript.lower())
    if len(words) < 4:
        return 0

    restarts = 0
    i = 0
    n = len(words)
    while i < n - 2:
        pair = tuple(words[i:i + 2])
        matched_later = False
        for j in range(i + 2, min(i + window_words, n - 1)):
            if tuple(words[j:j + 2]) == pair:
                restarts += 1
                i = j  # jump past the restarted segment
                matched_later = True
                break
        if not matched_later:
            i += 1
    return restarts


def analyze_delivery(pauses: List[Dict], transcript: str,
                     duration_sec: Optional[float]) -> Dict:
    """
    Aggregate one answer's pause timeline + transcript into delivery metrics.
    Safe on empty inputs (typed-text answers have no pauses).
    """
    clean = _normalize_pauses(pauses)
    duration = float(duration_sec) if duration_sec else None

    total_silence = sum(p["duration_sec"] for p in clean)
    longest = max((p["duration_sec"] for p in clean), default=0.0)
    silence_ratio = (
        round(total_silence / duration, 3)
        if duration and duration > 0 else 0.0
    )

    hesitations = [
        p for p in clean if p["duration_sec"] >= HESITATION_THRESHOLD_SEC
    ]
    restarts = detect_restarts(transcript)

    word_count = len(re.findall(r"[a-zA-Z']+", transcript or ""))
    wpm = (
        round(word_count / (duration / 60.0))
        if duration and duration >= 5 and word_count > 0 else None
    )

    # --- Composite hesitation score (higher = worse) ---------------------
    score = 0.0
    score += min(silence_ratio * 120.0, 35.0)       # heavy dead air
    score += min(len(hesitations), 5) * 7.0          # stuck moments
    score += min(longest / 2.0, 15.0)                # single long freeze
    score += min(restarts, 4) * 5.0                  # false starts
    hesitation_score = round(min(score, 100.0))

    return {
        "pause_count": len(clean),
        "total_silence_sec": round(total_silence, 1),
        "longest_pause_sec": round(longest, 1),
        "silence_ratio": silence_ratio,
        "hesitations": [
            {"offset_sec": round(p["offset_sec"], 1),
             "duration_sec": round(p["duration_sec"], 1)}
            for p in hesitations
        ],
        "restarts": restarts,
        "hesitation_score": hesitation_score,
        "words_per_minute": wpm,
        "word_count": word_count,
    }

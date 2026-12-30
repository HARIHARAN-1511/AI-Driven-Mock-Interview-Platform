"""
report_builder.py — Final report assembly for Nova interviews.

Consumes a completed InterviewSession and produces the full scored report:

    Per question
        - answer-depth score   (SBERT similarity vs. its grounding sources)
        - delivery metrics     (pauses, hesitations, restarts, WPM)
        - filler words         (VADER-side text analysis)
        - grammar issues       (LanguageTool, fillers excluded)
        - composite 0–100      (content 50% · delivery 25% · fillers 15% · grammar 10%)
        - exact source chunks  (traceability back to resume/JD)

    Whole interview
        - overall score + letter grade
        - hesitation timeline  (absolute interview clock positions)
        - weak areas aggregated by skill category
        - sentiment trend across answers
        - LLM-written summary / strengths / improvements / resources

Public API:
    build_report(session: InterviewSession) -> Dict
"""

import json
import re
from datetime import datetime, timezone
from typing import Dict, List

from analysis.audio_analysis import analyze_delivery
from analysis.depth_scoring import score_answer_depth
from analysis.llm_client import complete

# ---------------------------------------------------------------------------
# Analysis tool singletons (spaCy/VADER + LanguageTool public API)
# ---------------------------------------------------------------------------
_text_analyzer = None
_grammar_checker = None


def _get_text_analyzer():
    global _text_analyzer
    if _text_analyzer is None:
        from analysis.text_analysis import TextAnalyzer
        _text_analyzer = TextAnalyzer()
    return _text_analyzer


def _get_grammar_checker():
    global _grammar_checker
    if _grammar_checker is None:
        from analysis.grammar_check import GrammarChecker
        _grammar_checker = GrammarChecker()
    return _grammar_checker


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _clamp(x: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, x))


def _grade(score: float) -> str:
    if score >= 85:
        return "A"
    if score >= 70:
        return "B"
    if score >= 55:
        return "C"
    if score >= 40:
        return "D"
    return "F"


def _length_weight(depth: Dict) -> float:
    """0.3 for a very short answer, rising to 1.0 at full length."""
    return 0.3 + 0.7 * depth["length_adequacy"] / 100.0


def _estimate_duration_sec(answer: str) -> float:
    """Fallback answer duration when the client didn't send one (~140 WPM)."""
    words = max(len(re.findall(r"[a-zA-Z']+", answer)), 1)
    return round(words / (140 / 60.0), 1)


def _grammar_errors_excluding_fillers(grammar_result: Dict) -> List[Dict]:
    """LanguageTool issues only — the checker folds fillers in; we don't
    want them double-counted alongside the dedicated filler analysis."""
    return [
        e for e in grammar_result.get("errors", [])
        if not str(e.get("error", "")).startswith("Filler word detected")
    ]


def _full_source_texts(session, sources: List[Dict]) -> List[str]:
    """Resolve stored source snippets back to their full chunk texts."""
    texts = []
    for s in sources or []:
        chunk = session.rag.get_chunk(s.get("id", ""))
        if chunk:
            texts.append(chunk["text"])
    return texts


# ---------------------------------------------------------------------------
# Per-question scoring
# ---------------------------------------------------------------------------

def _score_question(session, record: Dict) -> Dict:
    """Compute every metric + the composite score for one answered question."""
    answer = record.get("answer") or ""
    spoken_duration = record.get("duration_sec")
    duration = spoken_duration or _estimate_duration_sec(answer)

    # 1. Delivery (pause timeline + restarts). Typed answers have no timing,
    #    so no speaking pace is reported for them.
    delivery = analyze_delivery(record.get("pauses"), answer, spoken_duration)

    # 2. Text analysis (fillers + sentiment)
    try:
        text_result = _get_text_analyzer().analyze_text(answer)
        fillers = text_result.get("filler_words", {"total": 0, "summary": {}})
        avg_polarity = (
            text_result.get("overall_analysis", {}).get("average_polarity") or 0.0
        )
    except Exception as e:
        print(f"[Report] Text analysis failed: {e}")
        fillers, avg_polarity = {"total": 0, "summary": {}}, 0.0

    # 3. Grammar (excluding filler entries to avoid double counting)
    grammar_checked = False
    try:
        grammar_result = _get_grammar_checker().check_text(answer)
        grammar_issues = _grammar_errors_excluding_fillers(grammar_result)
        grammar_checked = grammar_result.get("checked", False)
    except Exception as e:
        print(f"[Report] Grammar check failed: {e}")
        grammar_issues = []

    # 4. Depth vs. grounding sources
    source_texts = _full_source_texts(session, record.get("sources"))
    depth = score_answer_depth(answer, source_texts)

    # --- Composite --------------------------------------------------------
    word_count = max(delivery["word_count"], 1)
    filler_rate_per_100 = fillers["total"] / word_count * 100.0

    content_score = depth["depth_score"] * (0.7 + 0.3 * depth["length_adequacy"] / 100.0)
    delivery_score = max(0.0, 100.0 - delivery["hesitation_score"])
    filler_score = _clamp(100.0 - filler_rate_per_100 * 8.0)
    grammar_score = _clamp(100.0 - len(grammar_issues) * 12.0)

    # Delivery, fillers and grammar only count in full once the answer is long
    # enough to judge; a few words must not collect half the marks.
    weight = _length_weight(depth)

    composite = round(
        content_score * 0.50
        + (delivery_score * 0.25
           + filler_score * 0.15
           + grammar_score * 0.10) * weight
    )

    return {
        "id": record["id"],
        "type": record["type"],
        "parent_id": record["parent_id"],
        "entity": record["entity"],
        "question": record["question"],
        "grounding_note": record.get("grounding_note", ""),
        "grounding_quality": record.get("grounding_quality", "none"),
        "sources": record.get("sources", []),
        "answer": answer,
        "duration_sec": duration,
        "score": int(_clamp(composite)),
        "depth": depth,
        "delivery": delivery,
        "filler_words": fillers,
        "grammar_issues": grammar_issues[:8],
        "grammar_issue_count": len(grammar_issues),
        "grammar_checked": grammar_checked,
        "sentiment_compound": round(avg_polarity, 3),
    }


# ---------------------------------------------------------------------------
# LLM qualitative layer
# ---------------------------------------------------------------------------

_LLM_REPORT_SYSTEM = """You are Nova, an expert interview coach writing the final feedback report for a mock interview.
You receive per-question metrics (scores, hesitation, fillers, depth) plus the coverage map showing what each question probed.
Write concise, specific, encouraging-but-honest feedback tied to the ACTUAL data — reference concrete skills and moments.

Return ONLY valid JSON, no markdown fences:
{
  "summary": "<2-3 sentence overall assessment>",
  "strengths": ["<strength>", "..."],          // max 3
  "improvements": ["<area>", "..."],           // max 3
  "recommended_resources": ["<resource>", "..."] // max 3, concrete books/courses/practice ideas
}"""


def _llm_qualitative(session, questions: List[Dict], weak_areas: List[Dict]) -> Dict:
    """LLM-written narrative layer; falls back to rule-based copy on failure."""
    lines = []
    for i, q in enumerate(questions, 1):
        d = q["delivery"]
        lines.append(
            f"Q{i} [{q['entity']['name']} / {q['entity']['category']} / "
            f"{q['entity']['presence']}] score={q['score']} "
            f"depth={q['depth']['depth_score']} hesitations={len(d['hesitations'])} "
            f"longest_pause={d['longest_pause_sec']}s fillers={q['filler_words']['total']} "
            f"restarts={d['restarts']} wpm={d['words_per_minute']}"
        )
    weak_line = "; ".join(
        f"{w['category']} ({w['avg_score']}/100)" for w in weak_areas[:5]
    ) or "none"

    user = (
        f"JOB ROLE: {session.job_role}\n"
        f"COVERAGE GAPS PROBED: {', '.join(session.coverage_summary.get('gap_skills', [])[:8]) or 'none'}\n"
        f"MATCHED SKILLS PROBED: {', '.join(session.coverage_summary.get('matched_skills', [])[:8]) or 'none'}\n"
        f"WEAKEST CATEGORIES: {weak_line}\n\n"
        f"PER-QUESTION METRICS:\n" + "\n".join(lines)
    )

    fallback = {
        "summary": (
            f"You completed a {session.job_role} interview covering "
            f"{len(questions)} grounded questions. Review the per-question "
            f"breakdown below for specifics."
        ),
        "strengths": ["Completed every question in the session"],
        "improvements": [
            "Reduce long pauses by structuring answers before speaking",
            "Expand answers with concrete examples and measurable outcomes",
        ],
        "recommended_resources": [
            "Practice the STAR method (Situation, Task, Action, Result)",
            "Record yourself answering aloud and review pause patterns",
        ],
    }

    try:
        reply = complete(
            "large",
            messages=[
                {"role": "system", "content": _LLM_REPORT_SYSTEM},
                {"role": "user", "content": user},
            ],
            temperature=0.5,
            max_tokens=700,
        )
        data = json.loads(re.sub(r"^```(?:json)?\s*\n?|\n?```\s*$", "",
                                 reply))
        return {
            "ai": True,
            "summary": str(data.get("summary") or fallback["summary"]),
            "strengths": [str(s) for s in (data.get("strengths") or [])][:3]
                         or fallback["strengths"],
            "improvements": [str(s) for s in (data.get("improvements") or [])][:3]
                            or fallback["improvements"],
            "recommended_resources":
                [str(s) for s in (data.get("recommended_resources") or [])][:3]
                or fallback["recommended_resources"],
        }
    except Exception as e:
        print(f"[Report] LLM qualitative layer failed ({e}) — using fallback")
        return fallback


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def build_report(session) -> Dict:
    """
    Assemble the complete final report from a finished InterviewSession.
    """
    answered = [q for q in session.questions if q.get("answer")]
    scored = [_score_question(session, q) for q in answered]

    # --- Hesitation timeline (absolute interview clock) -------------------
    timeline_events: List[Dict] = []
    cursor = 0.0
    sentiment_trend: List[Dict] = []

    for q in scored:
        for h in q["delivery"]["hesitations"]:
            timeline_events.append({
                "t_sec": round(cursor + h["offset_sec"], 1),
                "duration_sec": h["duration_sec"],
                "question_id": q["id"],
                "entity": q["entity"]["name"],
            })
        cursor += q["duration_sec"]
        sentiment_trend.append({
            "question_id": q["id"],
            "compound": q["sentiment_compound"],
        })

    # --- Weak areas by skill category -------------------------------------
    by_category: Dict[str, List[int]] = {}
    category_entities: Dict[str, List[str]] = {}
    for q in scored:
        if q["type"] != "main":
            continue
        cat = q["entity"]["category"]
        by_category.setdefault(cat, []).append(q["score"])
        category_entities.setdefault(cat, []).append(q["entity"]["name"])

    weak_areas = sorted(
        (
            {
                "category": cat,
                "avg_score": round(sum(scores) / len(scores)),
                "probed_skills": category_entities[cat],
                "question_count": len(scores),
            }
            for cat, scores in by_category.items()
        ),
        key=lambda w: w["avg_score"],
    )

    # --- Aggregates ---------------------------------------------------------
    n = max(len(scored), 1)
    overall = round(sum(q["score"] for q in scored) / n)
    communication = round(sum(
        (max(0.0, 100.0 - q["delivery"]["hesitation_score"]) * 0.6
         + _clamp(100.0 - (q["filler_words"]["total"]
                           / max(q["delivery"]["word_count"], 1) * 100.0) * 8.0) * 0.25
         + _clamp(100.0 - q["grammar_issue_count"] * 12.0) * 0.15)
        * _length_weight(q["depth"])
        for q in scored
    ) / n)
    technical = round(sum(
        q["depth"]["depth_score"] * (0.7 + 0.3 * q["depth"]["length_adequacy"] / 100.0)
        for q in scored
    ) / n)

    total_fillers = sum(q["filler_words"]["total"] for q in scored)
    filler_summary: Dict[str, int] = {}
    for q in scored:
        for word, cnt in q["filler_words"].get("summary", {}).items():
            filler_summary[word] = filler_summary.get(word, 0) + cnt
    total_grammar = sum(q["grammar_issue_count"] for q in scored)
    wpms = [q["delivery"]["words_per_minute"] for q in scored
            if q["delivery"]["words_per_minute"]]
    total_silence = round(sum(q["delivery"]["total_silence_sec"] for q in scored), 1)
    total_restarts = sum(q["delivery"]["restarts"] for q in scored)

    llm_layer = _llm_qualitative(session, scored, weak_areas)

    return {
        "session_id": session.session_id,
        "job_role": session.job_role,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "overall_score": overall,
        "grade": _grade(overall),
        "summary": llm_layer["summary"],
        "strengths": llm_layer["strengths"],
        "improvements": llm_layer["improvements"],
        "recommended_resources": llm_layer["recommended_resources"],
        "communication_score": communication,
        "technical_score": round(_clamp(technical)),
        "ai_feedback": llm_layer.get("ai", False),
        "total_duration_sec": round(cursor, 1),
        "hesitation_timeline": {
            "total_duration_sec": round(cursor, 1),
            "events": sorted(timeline_events, key=lambda e: e["t_sec"]),
        },
        "sentiment_trend": sentiment_trend,
        "weak_areas_by_category": weak_areas,
        "coverage_summary": session.coverage_summary,
        "aggregate_metrics": {
            "questions_answered": len(scored),
            "total_fillers": total_fillers,
            "filler_summary": filler_summary,
            "total_grammar_issues": total_grammar,
            "grammar_checked": bool(scored) and all(q["grammar_checked"] for q in scored),
            "avg_words_per_minute": round(sum(wpms) / len(wpms)) if wpms else None,
            "total_silence_sec": total_silence,
            "total_restarts": total_restarts,
            "hesitation_event_count": len(timeline_events),
        },
        "questions": scored,
    }

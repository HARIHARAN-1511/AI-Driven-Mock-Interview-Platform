"""
interview_session.py — Server-side interview sessions for Nova.

Owns the full lifecycle of one adaptive interview:

    start   -> extract entities from resume + JD, build the coverage map,
               index both documents into dual ChromaDB collections
    turn    -> pop the next coverage target, retrieve grounding chunks,
               prompt the LLM under STRICT grounding rules, store the exact
               source chunks behind every question
    answer  -> record answer + client-measured pause timeline, optionally
               generate ONE grounded adaptive follow-up
    finish  -> hand the completed QA records (with provenance) to scoring

Sessions live in an in-memory dict keyed by session_id. A lock guards
mutations because FastAPI runs sync endpoints in a thread pool.

Public API:
    start_session(resume_text, jd_text, job_role, num_questions) -> InterviewSession
    get_session(session_id) -> InterviewSession
    session.next_question()      -> dict | None   (None = coverage exhausted)
    session.submit_answer(...)   -> {"followup": dict | None, "done": bool}
    session.public_state()       -> progress info for the UI
"""

import json
import re
import threading
import uuid
from typing import Dict, List, Optional

from analysis.coverage_map import build_coverage_map
from analysis.entity_extraction import extract_entities
from analysis.llm_client import complete
from analysis.session_rag import SessionRAG

_SESSIONS: Dict[str, "InterviewSession"] = {}
_LOCK = threading.Lock()

SNIPPET_LEN = 240  # chars of source chunk shown in UI / stored per question


# ===========================================================================
# PROMPTS — strict grounding is the whole point of Nova
# ===========================================================================

_QUESTION_SYSTEM = """You are Nova, an expert interviewer conducting a REAL interview grounded in the candidate's actual documents.

STRICT GROUNDING RULES (non-negotiable):
1. Ask about ONLY what appears in the provided EXCERPTS from the candidate's resume / job description.
2. NEVER invent technologies, projects, companies, metrics, or experiences that are not in the excerpts.
3. Ask exactly ONE specific, natural interview question (max 40 words).
4. If grounding quality is WEAK, stay conservative: ask whether/how the candidate has used the target topic WITHOUT asserting specific details you cannot see.

Return ONLY valid JSON, no markdown fences:
{"question": "<the interview question>", "grounding_note": "<one sentence: which excerpt detail this question probes>"}"""

_PRESENCE_FRAMING = {
    "gap": (
        "This skill/requirement appears in the JOB DESCRIPTION but NOT on the resume. "
        "Probe whether the candidate actually has hands-on experience with it."
    ),
    "matched": (
        "This appears in BOTH the resume and the job description. "
        "Probe the DEPTH and authenticity of the claimed experience."
    ),
    "general": (
        "This is a general interview topic. Tie it to the role and to whatever "
        "the excerpts say about the candidate's work, in any profession."
    ),
    "project": (
        "This is a named project from the candidate's resume. "
        "Probe concrete specifics: their role, decisions, and outcomes."
    ),
}


# Used to fill the interview when the documents name too few known skills
# (non-technical roles, short job descriptions).
_GENERAL_TOPICS = [
    ("Relevant experience",
     "What experience has best prepared you for this role? Give a specific example."),
    ("Problem solving",
     "Tell me about a difficult problem you faced at work or in study, and how you solved it."),
    ("Teamwork",
     "Describe a time you disagreed with a colleague. What did you do, and how did it end?"),
    ("Working under pressure",
     "Tell me about a time you had too much to do at once. How did you decide what came first?"),
    ("Learning from mistakes",
     "Describe a mistake you made, how you handled it, and what you changed afterwards."),
    ("Motivation",
     "Why do you want this role, and what would you like to achieve in your first year?"),
    ("Communication",
     "Tell me about a time you had to explain something complicated to someone unfamiliar with it."),
    ("Initiative",
     "Give an example of something you improved without being asked."),
    ("Feedback",
     "What is the most useful criticism you have received, and what did you do with it?"),
    ("Proudest achievement",
     "Which achievement are you proudest of, and what was your own part in it?"),
]


def _pad_coverage(entries: List[Dict], needed: int) -> List[Dict]:
    """Append general topics until there are at least `needed` entries."""
    for name, question in _GENERAL_TOPICS:
        if len(entries) >= needed:
            break
        entries.append({
            "id": f"general:{name.lower()}",
            "name": name,
            "category": "General",
            "presence": "general",
            "priority": len(entries),
            "question": question,
        })
    return entries


# ===========================================================================
# HELPERS
# ===========================================================================

def _format_excerpts(hits: List[Dict]) -> str:
    """Render retrieved chunks with explicit source labels for the prompt."""
    if not hits:
        return "(no excerpts retrieved)"
    blocks = []
    for i, h in enumerate(hits, 1):
        label = "RESUME" if h["source"] == "resume" else "JOB DESCRIPTION"
        blocks.append(f"[Excerpt {i} — {label}, section: {h['section']}]\n{h['text']}")
    return "\n\n".join(blocks)


def _format_sources(hits: List[Dict]) -> List[Dict]:
    """Trimmed source records stored behind each question (traceability)."""
    return [
        {
            "id": h["id"],
            "source": h["source"],
            "section": h["section"],
            "snippet": h["text"][:SNIPPET_LEN],
            "distance": round(h["distance"], 3),
        }
        for h in hits
    ]


def _strip_fences(text: str) -> str:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*\n?", "", text)
    text = re.sub(r"\n?```\s*$", "", text)
    return text.strip()


def _parse_json_object(raw: str) -> Dict:
    cleaned = _strip_fences(raw)
    return json.loads(cleaned)


# ===========================================================================
# SESSION CLASS
# ===========================================================================

class InterviewSession:
    """State machine for one adaptive, grounded interview."""

    def __init__(self, resume_text: str, jd_text: str,
                 job_role: str, num_questions: int = 5):
        self.session_id = f"sess_{uuid.uuid4().hex[:12]}"
        self.resume_text = resume_text or ""
        self.jd_text = jd_text or ""
        self.job_role = job_role or "Behavioral"
        self.num_questions = max(1, min(int(num_questions), 10))

        # --- Grounding infrastructure -----------------------------------
        self.resume_entities = extract_entities(self.resume_text)
        self.jd_entities = extract_entities(self.jd_text)
        coverage = build_coverage_map(
            self.resume_entities, self.jd_entities, self.num_questions
        )
        self.coverage_entries: List[Dict] = _pad_coverage(
            coverage["entries"], self.num_questions
        )
        self.coverage_summary: Dict = coverage["summary"]

        self.rag = SessionRAG(self.session_id)
        self.rag.index(self.resume_text, self.jd_text)

        # --- Interview state ---------------------------------------------
        self.next_entry_index = 0
        self.questions: List[Dict] = []       # every asked question (main + follow-up)
        self.followups_used: Dict[str, int] = {}
        self.started_at = None
        self.finished = False

    # ------------------------------------------------------------------
    # QUESTION GENERATION
    # ------------------------------------------------------------------

    def next_question(self) -> Optional[Dict]:
        """
        Pop the next coverage target and generate a grounded question.
        Returns the public view of the question, or None when the coverage
        map is exhausted (caller should finish the interview).
        """
        if self.next_entry_index >= len(self.coverage_entries):
            return None

        entry = self.coverage_entries[self.next_entry_index]
        self.next_entry_index += 1

        query = f"{entry['name']} — {entry['category']} — {self.job_role}"
        hits = self.rag.retrieve(query, top_k=3)
        quality = SessionRAG.grounding_quality(hits)

        question_text, note = self._ask_llm_for_question(entry, hits, quality)

        record = {
            "id": f"q{len(self.questions) + 1}",
            "type": "main",
            "parent_id": None,
            "entity": {
                "id": entry["id"],
                "name": entry["name"],
                "category": entry["category"],
                "presence": entry["presence"],
            },
            "question": question_text,
            "grounding_note": note,
            "grounding_quality": quality,
            "sources": _format_sources(hits),
            "answer": None,
            "pauses": [],
            "duration_sec": None,
        }
        self.questions.append(record)
        return self._public_view(record)

    def _ask_llm_for_question(self, entry: Dict, hits: List[Dict],
                              quality: str):
        """Call the LLM under strict grounding rules; fall back safely."""
        framing = _PRESENCE_FRAMING.get(entry["presence"], "")
        user_content = (
            f"TARGET TOPIC: {entry['name']} (category: {entry['category']})\n"
            f"CONTEXT: {framing}\n"
            f"JOB ROLE: {self.job_role}\n"
            f"GROUNDING QUALITY: {quality}\n\n"
            f"EXCERPTS FROM THE CANDIDATE'S DOCUMENTS:\n{_format_excerpts(hits)}\n\n"
            f"Ask ONE interview question probing the target topic, strictly "
            f"grounded in the excerpts above."
        )
        try:
            reply = complete(
                "fast",
                messages=[
                    {"role": "system", "content": _QUESTION_SYSTEM},
                    {"role": "user", "content": user_content},
                ],
                temperature=0.6,
                max_tokens=200,
            )
            data = _parse_json_object(reply)
            question_text = str(data.get("question", "")).strip()
            note = str(data.get("grounding_note", "")).strip()
            if question_text:
                return question_text, note
        except Exception as e:
            print(f"[Session] Question LLM failed ({e}) — using safe fallback")

        # Safe fallback: still document-derived (the entity came from their
        # own resume/JD), just not LLM-phrased.
        if entry["presence"] == "general":
            fallback = entry["question"]
        elif entry["presence"] == "gap":
            fallback = (
                f"The role requires hands-on experience with {entry['name']}. "
                f"Walk me through your actual experience with it — what have "
                f"you built or operated, and how deep does that experience go?"
            )
        elif entry["presence"] == "project":
            fallback = (
                f"Tell me about '{entry['name']}' — your specific role, the key "
                f"decisions you made, and the measurable outcome."
            )
        else:
            fallback = (
                f"Your background includes {entry['name']}. Describe the most "
                f"challenging problem you solved with it and why it was hard."
            )
        return fallback, f"Safe fallback question probing {entry['name']}."

    # ------------------------------------------------------------------
    # ANSWERS & FOLLOW-UPS
    # ------------------------------------------------------------------

    def submit_answer(self, question_id: str, answer: str,
                      pauses: Optional[List[Dict]] = None,
                      duration_sec: Optional[float] = None) -> Dict:
        """
        Record an answer. May attach ONE grounded follow-up (only for main
        questions, only once each). Returns {"followup", "done"}.
        """
        record = self._find_question(question_id)
        if record is None:
            raise KeyError(f"Unknown question id: {question_id}")

        record["answer"] = answer
        record["pauses"] = pauses or []
        record["duration_sec"] = duration_sec

        followup = None
        if record["type"] == "main" and self.followups_used.get(record["id"], 0) < 1:
            followup = self._maybe_followup(record)
            if followup is not None:
                self.followups_used[record["id"]] = 1
                self.questions.append(followup)

        return {
            "followup": self._public_view(followup) if followup else None,
            "done": self.is_complete(),
        }

    def _maybe_followup(self, parent: Dict) -> Optional[Dict]:
        """Generate one adaptive follow-up grounded in the actual answer."""
        answer = parent["answer"] or ""
        if len(answer.split()) < 8:
            return None  # too short to dig into

        hits = self.rag.retrieve(f"{parent['question']} {answer}", top_k=2)

        system = (
            "You are Nova, an expert interviewer. The candidate just answered. "
            "Decide whether ONE deeper follow-up is warranted.\n"
            "Rules:\n"
            "- Ground the follow-up ONLY in the candidate's answer and the excerpts.\n"
            "- Never invent details.\n"
            "- If the answer was already thorough and specific, return exactly: COMPLETE\n"
            'Otherwise return ONLY JSON: {"question": "<follow-up, max 25 words>"}'
        )
        user = (
            f"ORIGINAL QUESTION: {parent['question']}\n"
            f"CANDIDATE'S ANSWER: {answer}\n\n"
            f"RELEVANT EXCERPTS:\n{_format_excerpts(hits)}"
        )
        try:
            reply = complete(
                "fast",
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                temperature=0.5,
                max_tokens=120,
            )
            raw = reply
            if "COMPLETE" in raw.upper():
                return None
            data = _parse_json_object(raw)
            fq = str(data.get("question", "")).strip().strip('"')
            if not fq or len(fq) < 6:
                return None

            return {
                "id": f"{parent['id']}-f",
                "type": "followup",
                "parent_id": parent["id"],
                "entity": parent["entity"],
                "question": fq,
                "grounding_note": "Adaptive follow-up on the candidate's answer.",
                "grounding_quality": SessionRAG.grounding_quality(hits),
                "sources": _format_sources(hits),
                "answer": None,
                "pauses": [],
                "duration_sec": None,
            }
        except Exception as e:
            print(f"[Session] Follow-up LLM failed ({e})")
            return None

    # ------------------------------------------------------------------
    # STATE HELPERS
    # ------------------------------------------------------------------

    def _find_question(self, question_id: str) -> Optional[Dict]:
        for q in self.questions:
            if q["id"] == question_id:
                return q
        return None

    def mains_answered(self) -> int:
        return sum(
            1 for q in self.questions
            if q["type"] == "main" and q["answer"] is not None
        )

    def is_complete(self) -> bool:
        if self.mains_answered() >= self.num_questions:
            return True
        # Coverage exhausted and nothing pending an answer.
        pending = any(q["answer"] is None for q in self.questions)
        return (not pending) and self.next_entry_index >= len(self.coverage_entries)

    @staticmethod
    def _public_view(record: Dict) -> Dict:
        """API-facing projection of a question record."""
        return {
            "id": record["id"],
            "type": record["type"],
            "parent_id": record["parent_id"],
            "entity": record["entity"],
            "question": record["question"],
            "grounding_note": record["grounding_note"],
            "grounding_quality": record["grounding_quality"],
            "sources": record["sources"],
        }

    def public_state(self) -> Dict:
        return {
            "session_id": self.session_id,
            "job_role": self.job_role,
            "num_questions": self.num_questions,
            "mains_answered": self.mains_answered(),
            "coverage_summary": self.coverage_summary,
            "resume_skills_found": len(self.resume_entities.get("skills", [])),
            "jd_skills_found": len(self.jd_entities.get("skills", [])),
        }


# ===========================================================================
# MODULE-LEVEL API
# ===========================================================================

def start_session(resume_text: str, jd_text: str,
                  job_role: str, num_questions: int = 5) -> InterviewSession:
    session = InterviewSession(resume_text, jd_text, job_role, num_questions)
    with _LOCK:
        _SESSIONS[session.session_id] = session
    print(f"[Session] Started {session.session_id} "
          f"({len(session.coverage_entries)} coverage targets)")
    return session


def get_session(session_id: str) -> InterviewSession:
    session = _SESSIONS.get(session_id)
    if session is None:
        raise KeyError(f"Unknown or expired session: {session_id}")
    return session

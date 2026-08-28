"""
Nova AI Interviewer API — FastAPI backend.

NEW (Nova RAG pipeline):
    POST /parse-jd          JD file -> text
    POST /extract-entities  text -> skills/tools/projects/years preview
    POST /start-session     build coverage map + dual-collection index
    POST /next-question     next grounded question (+ source chunks)
    POST /submit-answer     record answer/pauses -> adaptive follow-up?
    POST /finish-session    full scored report (depth, delivery, timeline)

LEGACY (still functional):
    POST /parse-resume, /generate-questions, /generate-followup,
    /generate-feedback, /analyze-text, /analyze-grammar, /analyze-speech
"""

import json
import os
import re
import shutil
import tempfile
import threading
from typing import Optional

import pdfplumber
from dotenv import find_dotenv, load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from pydantic import BaseModel

# Import analysis modules
from analysis.grammar_check import GrammarChecker
from analysis.speech_to_text import SpeechRecognizer
from analysis.text_analysis import TextAnalyzer
from analysis.llm_client import get_client, get_model

# Nova session pipeline (graceful degradation if deps are missing)
try:
    from analysis.interview_session import start_session, get_session
    SESSIONS_AVAILABLE = True
    print("[main] [OK] Session pipeline loaded")
except ImportError as e:
    SESSIONS_AVAILABLE = False
    print(f"[main] [FAIL] Session pipeline unavailable: {e}")

try:
    from analysis.report_builder import build_report
    REPORT_AVAILABLE = True
    print("[main] [OK] Report builder loaded")
except ImportError as e:
    REPORT_AVAILABLE = False
    print(f"[main] [FAIL] Report builder unavailable: {e}")

load_dotenv(find_dotenv(usecwd=True) or find_dotenv())

app = FastAPI(title="Nova AI Interviewer API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, replace with your frontend URL
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize analysis tools
grammar_checker = GrammarChecker()
speech_recognizer = SpeechRecognizer()
text_analyzer = TextAnalyzer()


# --- Startup warmup: pre-load heavy models in the background so the first
# interview turn isn't slow (~80MB MiniLM download happens once, ever). ----
@app.on_event("startup")
def _warmup() -> None:
    def _warm():
        try:
            from analysis.session_rag import get_embedding_model
            get_embedding_model()
            print("[main] [OK] Embedding model warmed up")
        except Exception as e:
            print(f"[main] Embedding warmup skipped: {e}")

    threading.Thread(target=_warm, daemon=True).start()


# Load fallback questions
FALLBACK_QUESTIONS = {}
fallback_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "questions.json")
try:
    with open(fallback_path, "r") as f:
        FALLBACK_QUESTIONS = json.load(f)
except Exception:
    FALLBACK_QUESTIONS = {
        "Behavioral": [
            "Tell me about yourself and walk me through your most impactful project.",
            "Describe a time you faced a technical challenge and how you overcame it.",
            "Tell me about a time you disagreed with a teammate. How did you resolve it?",
            "What is your greatest technical strength and how have you applied it?",
            "Where do you see yourself in 3 years and how does this role fit that vision?"
        ]
    }


# --- Pydantic Models ---

class QuestionRequest(BaseModel):
    resume_text: str = ""
    job_role: str = "Behavioral"
    num_questions: int = 5
    session_id: str = ""

class FollowupRequest(BaseModel):
    question: str
    answer: str
    job_role: str = ""
    resume_text: str = ""
    session_id: str = ""

class FeedbackRequest(BaseModel):
    job_role: str
    resume_text: str = ""
    qa_pairs: list
    grammar_analysis: dict = {}
    sentiment_analysis: dict = {}

class TextRequest(BaseModel):
    text: str

class ExtractEntitiesRequest(BaseModel):
    text: str

class StartSessionRequest(BaseModel):
    resume_text: str = ""
    jd_text: str = ""
    job_role: str = "Behavioral"
    num_questions: int = 5

class NextQuestionRequest(BaseModel):
    session_id: str

class SubmitAnswerRequest(BaseModel):
    session_id: str
    question_id: str
    answer: str
    pauses: list = []
    duration_sec: Optional[float] = None

class FinishSessionRequest(BaseModel):
    session_id: str


# --- Helpers ---

def strip_markdown_fences(text: str) -> str:
    """Strip markdown code fences (```json ... ```) from LLM responses."""
    text = text.strip()
    text = re.sub(r'^```(?:json)?\s*\n?', '', text)
    text = re.sub(r'\n?```\s*$', '', text)
    return text.strip()


def _extract_text_from_upload(file: UploadFile) -> str:
    """Shared PDF/TXT text extraction for resume and JD uploads."""
    suffix = os.path.splitext(file.filename or "file.pdf")[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp_file:
        shutil.copyfileobj(file.file, temp_file)
        temp_path = temp_file.name

    try:
        if suffix.lower() == ".pdf":
            with pdfplumber.open(temp_path) as pdf:
                text = "\n".join(page.extract_text() or "" for page in pdf.pages)
        elif suffix.lower() in [".txt", ".text"]:
            with open(temp_path, "r", encoding="utf-8") as f:
                text = f.read()
        else:
            raise HTTPException(status_code=400,
                                detail="Unsupported file type. Please upload PDF or TXT.")
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            pass

    if not text.strip():
        raise HTTPException(status_code=400,
                            detail="Could not extract text from the uploaded file.")
    return text.strip()


def get_fallback_questions(job_role: str, num_questions: int = 5) -> list:
    """Get fallback questions from the local question bank."""
    if job_role in FALLBACK_QUESTIONS:
        questions = FALLBACK_QUESTIONS[job_role]
    else:
        matched = None
        for key in FALLBACK_QUESTIONS:
            if key.lower() in job_role.lower() or job_role.lower() in key.lower():
                matched = key
                break
        if matched:
            questions = FALLBACK_QUESTIONS[matched]
        else:
            questions = FALLBACK_QUESTIONS.get("Behavioral", [
                "Tell me about yourself.",
                "Describe a challenge you overcame.",
                "What is your greatest strength?",
                "Where do you see yourself in 3 years?",
                "Why are you interested in this role?"
            ])
    return questions[:num_questions]


# --- Root ---

@app.get("/")
async def root():
    return {"message": "Welcome to Nova AI Interviewer API"}


# ===========================================================================
# NOVA PIPELINE ENDPOINTS
# ===========================================================================

@app.post("/parse-jd")
async def parse_jd(file: UploadFile = File(...)):
    """Parse an uploaded PDF/TXT job description into raw text."""
    try:
        return {"jd_text": _extract_text_from_upload(file)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error parsing JD: {str(e)}")


@app.post("/extract-entities")
async def extract_entities(request: ExtractEntitiesRequest):
    """Extract skills/tools/projects/experience for the setup-screen preview."""
    try:
        from analysis.entity_extraction import extract_entities
        return extract_entities(request.text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Entity extraction failed: {str(e)}")


@app.post("/start-session")
async def start_interview_session(request: StartSessionRequest):
    """
    Build the coverage map, index resume+JD into dual ChromaDB collections,
    and return the session id plus a summary of what will be probed.
    """
    if not SESSIONS_AVAILABLE:
        raise HTTPException(status_code=503,
                            detail="Session pipeline unavailable — install chromadb + sentence-transformers")
    if not request.resume_text.strip() and not request.jd_text.strip():
        raise HTTPException(status_code=400,
                            detail="Provide at least a resume or a job description.")

    try:
        session = start_session(
            resume_text=request.resume_text,
            jd_text=request.jd_text,
            job_role=request.job_role,
            num_questions=request.num_questions,
        )
        state = session.public_state()
        state["coverage_entries"] = [
            {"id": e["id"], "name": e["name"], "category": e["category"],
             "presence": e["presence"]}
            for e in session.coverage_entries
        ]
        return state
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to start session: {str(e)}")


@app.post("/next-question")
async def next_question(request: NextQuestionRequest):
    """Generate the next grounded interview question for this session."""
    if not SESSIONS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Session pipeline unavailable")
    try:
        session = get_session(request.session_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))

    try:
        question = session.next_question()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Question generation failed: {str(e)}")

    if question is None:
        # Coverage map exhausted — wrap up early.
        return {"done": True, "question": None}
    return {"done": False, "question": question}


@app.post("/submit-answer")
async def submit_answer(request: SubmitAnswerRequest):
    """
    Record an answer (+ client-measured pause timeline). Returns either a
    grounded follow-up question or done=True when the interview is complete.
    """
    if not SESSIONS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Session pipeline unavailable")
    try:
        session = get_session(request.session_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))

    try:
        result = session.submit_answer(
            question_id=request.question_id,
            answer=request.answer,
            pauses=request.pauses,
            duration_sec=request.duration_sec,
        )
        return result
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Submit answer failed: {str(e)}")


@app.post("/finish-session")
async def finish_session(request: FinishSessionRequest):
    """Score everything and assemble the final report."""
    if not (SESSIONS_AVAILABLE and REPORT_AVAILABLE):
        raise HTTPException(status_code=503, detail="Report pipeline unavailable")
    try:
        session = get_session(request.session_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))

    try:
        return build_report(session)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Report generation failed: {str(e)}")


# ===========================================================================
# LEGACY ENDPOINTS (unchanged behavior)
# ===========================================================================

@app.post("/parse-resume")
async def parse_resume(file: UploadFile = File(...)):
    """Parse a PDF or TXT resume and extract text."""
    try:
        return {"resume_text": _extract_text_from_upload(file)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error parsing resume: {str(e)}")


@app.post("/generate-questions")
async def generate_questions(request: QuestionRequest):
    """Legacy: generate role-aware questions from the resume via Groq."""
    try:
        system_prompt = f"""You are Nova, a professional AI interviewer. You conduct concise, adaptive interviews.
Given the candidate's resume and target job role, generate exactly {request.num_questions} interview questions.
Mix behavioral (STAR-format) and technical questions relevant to the role and resume.
Return ONLY a JSON array of strings. No markdown, no numbering, no explanation."""

        user_content = f"Job Role: {request.job_role}\n"
        if request.resume_text:
            resume_context = None
            try:
                from analysis.resume_rag import get_or_create_rag
                rag = get_or_create_rag(request.resume_text, request.session_id)
                relevant_chunks = rag.retrieve(
                    f"skills and projects relevant to {request.job_role}", top_k=3
                )
                if relevant_chunks:
                    resume_context = "\n---\n".join(relevant_chunks)
                    print(f"[RAG] Using {len(relevant_chunks)} retrieved chunks")
            except Exception as rag_err:
                print(f"[RAG] Retrieval failed, falling back to raw resume: {rag_err}")

            if resume_context:
                user_content += f"\nRelevant Resume Sections (retrieved via RAG):\n{resume_context}"
            else:
                user_content += f"\nCandidate Resume:\n{request.resume_text[:3000]}"
        else:
            user_content += "\nNo resume provided. Generate general questions for this role."

        response = get_client().chat.completions.create(
            model=get_model("fast"),
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content}
            ],
            temperature=0.7,
            max_tokens=1000
        )

        cleaned = strip_markdown_fences(response.choices[0].message.content)
        questions = json.loads(cleaned)

        if not isinstance(questions, list) or len(questions) == 0:
            raise ValueError("Invalid response format")

        return {"questions": questions[:request.num_questions]}

    except Exception as e:
        print(f"LLM error for generate-questions: {e}")
        fallback = get_fallback_questions(request.job_role, request.num_questions)
        return {"questions": fallback}


@app.post("/generate-followup")
async def generate_followup(request: FollowupRequest):
    """Legacy: one adaptive follow-up based on the candidate's answer."""
    try:
        system_prompt = """You are Nova, a professional AI interviewer. The candidate just answered an interview question.
Generate ONE short follow-up question (max 20 words) that digs deeper into their answer.
If the answer was complete and detailed, return exactly: "COMPLETE"
Return only the follow-up question or "COMPLETE". No explanation."""

        user_content = f"Question: {request.question}\nAnswer: {request.answer}"
        if request.job_role:
            user_content += f"\nJob Role: {request.job_role}"

        if request.resume_text:
            try:
                from analysis.resume_rag import get_or_create_rag
                rag = get_or_create_rag(request.resume_text, request.session_id)
                relevant_chunks = rag.retrieve(
                    f"{request.question} {request.answer}", top_k=2
                )
                if relevant_chunks:
                    user_content += f"\nRelevant Resume Context:\n" + "\n---\n".join(relevant_chunks)
            except Exception as rag_err:
                print(f"[RAG] Follow-up retrieval failed: {rag_err}")

        response = get_client().chat.completions.create(
            model=get_model("fast"),
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content}
            ],
            temperature=0.6,
            max_tokens=100
        )

        followup = response.choices[0].message.content.strip().strip('"').strip("'")
        return {"followup": followup}

    except Exception as e:
        print(f"LLM error for generate-followup: {e}")
        return {"followup": "COMPLETE"}


@app.post("/generate-feedback")
async def generate_feedback(request: FeedbackRequest):
    """Legacy: comprehensive LLM feedback for a completed Q&A set."""
    try:
        system_prompt = """You are Nova, a professional AI interviewer. You have just completed a mock interview session.
Analyze the candidate's performance across all questions and generate a structured feedback report.

Return ONLY valid JSON with this exact structure (no markdown, no extra text):
{
  "overall_score": <number 0-100>,
  "grade": "<A/B/C/D/F>",
  "summary": "<2-3 sentence overall assessment>",
  "strengths": ["<strength 1>", "<strength 2>", "<strength 3>"],
  "improvements": ["<area 1>", "<area 2>", "<area 3>"],
  "question_scores": [
    { "question": "<q>", "score": <0-10>, "feedback": "<1 sentence>" }
  ],
  "communication_score": <0-100>,
  "technical_score": <0-100>,
  "recommended_resources": ["<resource 1>", "<resource 2>"]
}"""

        qa_text = ""
        for i, qa in enumerate(request.qa_pairs, 1):
            qa_text += f"\nQ{i}: {qa.get('question', '')}\nA{i}: {qa.get('answer', '')}\n"

        user_content = f"Job Role: {request.job_role}\n"
        if request.resume_text:
            user_content += f"\nResume Summary: {request.resume_text[:1500]}\n"
        user_content += f"\nInterview Q&A:{qa_text}"

        if request.grammar_analysis:
            user_content += f"\nGrammar Analysis: {json.dumps(request.grammar_analysis)}"
        if request.sentiment_analysis:
            user_content += f"\nSentiment Analysis: {json.dumps(request.sentiment_analysis)}"

        response = get_client().chat.completions.create(
            model=get_model("large"),
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content}
            ],
            temperature=0.5,
            max_tokens=2000
        )

        cleaned = strip_markdown_fences(response.choices[0].message.content)
        return json.loads(cleaned)

    except Exception as e:
        print(f"LLM error for generate-feedback: {e}")
        question_scores = []
        for qa in request.qa_pairs:
            question_scores.append({
                "question": qa.get("question", ""),
                "score": 5,
                "feedback": "Unable to generate detailed feedback. Please try again."
            })

        return {
            "overall_score": 50,
            "grade": "C",
            "summary": "We were unable to generate detailed AI feedback at this time. Please review your answers and try again.",
            "strengths": ["Completed the interview session", "Showed initiative by practicing"],
            "improvements": ["Try again for detailed AI-powered feedback"],
            "question_scores": question_scores,
            "communication_score": 50,
            "technical_score": 50,
            "recommended_resources": [
                "Practice with the STAR method for behavioral questions",
                "Review common technical concepts for your target role"
            ]
        }


@app.post("/analyze-text")
async def analyze_text(request: TextRequest):
    """Analyze text for grammar, sentiment, and filler words."""
    try:
        text_result = text_analyzer.analyze_text(request.text)
        grammar_result = grammar_checker.check_text(request.text)
        return {
            "text_analysis": text_result,
            "grammar_analysis": grammar_result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/analyze-grammar")
async def analyze_grammar(request: TextRequest):
    try:
        return grammar_checker.check_text(request.text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/analyze-speech")
async def analyze_speech(file: UploadFile = File(...)):
    try:
        contents = await file.read()
        text = speech_recognizer.recognize_from_bytes(contents)
        if text is None:
            raise HTTPException(status_code=400, detail="Could not recognize speech")
        return {"text": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

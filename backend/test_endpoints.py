"""Smoke test against a running backend: python test_endpoints.py"""
import requests

BASE_URL = "http://localhost:8000"
TEXT = "I am a software engineer with 5 years of experience building APIs in Python."


def post(path, body):
    response = requests.post(f"{BASE_URL}{path}", json=body, timeout=120)
    print(path, response.status_code)
    response.raise_for_status()
    return response.json()


def main():
    post("/analyze-grammar", {"text": TEXT})
    post("/analyze-text", {"text": TEXT})
    session = post("/start-session", {"resume_text": TEXT, "job_role": "Backend", "num_questions": 1})
    sid = session["session_id"]
    question = post("/next-question", {"session_id": sid})["question"]
    post("/submit-answer", {"session_id": sid, "question_id": question["id"], "answer": TEXT})
    report = post("/finish-session", {"session_id": sid})
    print("Overall score:", report["overall_score"], "| AI feedback:", report["ai_feedback"])


if __name__ == "__main__":
    main()

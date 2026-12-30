# Nova Backend

FastAPI backend for the mock interview app. Python 3.11–3.13.

## Run

From the project root:

```bash
cp .env.example .env   # add GROQ_API_KEY
bash backend/setup.sh  # or: python backend/setup.py
```

The server starts at `http://localhost:8000`; API docs are at `/docs`.

## Interview endpoints

| Endpoint | Purpose |
|---|---|
| `POST /parse-resume`, `POST /parse-jd` | PDF or TXT to text |
| `POST /extract-entities` | Skills preview |
| `POST /start-session` | Build the coverage map and index the documents |
| `POST /next-question` | Next question |
| `POST /submit-answer` | Record an answer, maybe return a follow-up |
| `POST /finish-session` | Scored report |

## Tests

```bash
cd backend
pip install pytest
pytest test_rag_core.py
python test_endpoints.py   # needs the server running
```

Sessions are kept in memory, so restarting the server ends them.

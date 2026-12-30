#!/bin/bash
set -e
echo "Setting up Nova AI Interviewer backend..."
cd backend

# Create venv if not exists
if [ ! -d "venv" ]; then
  python3 -m venv venv
fi

source venv/bin/activate

# Install deps
pip install -r requirements.txt --quiet

# Download spaCy model
python -m spacy download en_core_web_sm --quiet

echo "Starting FastAPI backend on port 8000..."
uvicorn main:app --reload --host 0.0.0.0 --port 8000

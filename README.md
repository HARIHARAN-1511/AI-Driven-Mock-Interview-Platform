# Nova — Free AI Mock Interviewer

Nova is a Zara-style AI interview practice app that generates personalized, adaptive interview questions from your resume and gives detailed professional feedback — completely free.

## Features
- Resume-aware question generation (upload your PDF resume)
- 5-question adaptive interview with follow-up questions
- Browser-based speech recognition (no audio upload needed)
- Professional feedback report: scores, strengths, gaps, recommendations
- Grammar + sentiment + filler word analysis
- 100% free: Groq API (free tier) + browser Web Speech API

## Quick Start

### 1. Get a free Groq API key
Go to https://console.groq.com → sign up → create an API key (no credit card required)

### 2. Set up environment
```bash
cp .env.example .env
# Add your GROQ_API_KEY to .env
```

### 3. Start the backend
```bash
bash backend/setup.sh
```

### 4. Start the frontend (new terminal)
```bash
npm install
npm run dev
```

### 5. Open the app
http://localhost:3000

## Tech Stack
- Frontend: Next.js, React, Tailwind CSS, Framer Motion
- Backend: FastAPI, Python
- AI: Groq API (Llama 3.1) — free tier
- NLP: spaCy, VADER, LanguageTool (all local/free)
- Speech: Browser Web Speech API (free, no server needed)

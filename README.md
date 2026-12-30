# 🤖 AI-Driven Mock Interview Platform

[![Next.js](https://img.shields.io/badge/Next.js-14-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.100+-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![Groq AI](https://img.shields.io/badge/AI-Groq%20gpt--oss-orange?style=for-the-badge)](https://groq.com/)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE.md)

Welcome to the **AI-Driven Mock Interview Platform**! An intelligent, adaptive AI interview practice platform that generates personalized interview questions from your resume and job description, offering real-time feedback, grammar, sentiment, and hesitation analysis.

## 🌟 Key Features
- Resume-aware question generation (upload your PDF resume)
- 5-question adaptive interview with follow-up questions
- Browser-based speech recognition in Chrome and Edge, or type your answers
- Professional feedback report: scores, strengths, gaps, recommendations, per-question sources and a hesitation timeline
- Grammar + sentiment + filler word analysis
- 100% free: Groq API (free tier) + browser Web Speech API

## Privacy
- Your resume, job description and answers are sent to the LLM provider you configure (Groq or OpenRouter).
- Grammar checking sends answer text to the public languagetool.org API. Set `GRAMMAR_CHECK=off` to disable it.
- Chrome's speech recognition processes audio on Google's servers.

## Quick Start

Requires Node.js 18.18+ and Python 3.11–3.13.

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
- AI: Groq API (gpt-oss) — free tier
- NLP: spaCy, VADER, sentence-transformers (local); LanguageTool (public API)
- Speech: Browser Web Speech API (free, no server needed)

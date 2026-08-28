# 🤖 AI-Driven Mock Interview Platform

[![Next.js](https://img.shields.io/badge/Next.js-14-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.100+-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![Groq AI](https://img.shields.io/badge/AI-Groq%20Llama%203.1-orange?style=for-the-badge)](https://groq.com/)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE.md)

Welcome to the **AI-Driven Mock Interview Platform**! An intelligent, adaptive AI interview practice platform that generates personalized interview questions from your resume and job description, offering real-time feedback, grammar, sentiment, and hesitation analysis.

## 🌟 Key Features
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

"""
llm_client.py — Provider-agnostic LLM client for Nova.

Supports Groq and OpenRouter through their OpenAI-compatible APIs.
Everything is configured via environment variables (loaded from .env):

    LLM_PROVIDER=groq            # "groq" | "openrouter"
    GROQ_API_KEY=gsk_...         # used when provider is groq
    OPENROUTER_API_KEY=sk-or-... # used when provider is openrouter
    LLM_MODEL_FAST=...           # optional override — questions / follow-ups
    LLM_MODEL_LARGE=...          # optional override — final feedback report

Usage:
    from analysis.llm_client import get_client, get_model

    client = get_client()
    response = client.chat.completions.create(
        model=get_model("fast"),
        messages=[...],
    )
"""

import os
from typing import Optional

from dotenv import find_dotenv, load_dotenv
from openai import OpenAI

# Walk up from cwd so the root-level .env is found whether uvicorn is
# started from backend/ or the project root.
load_dotenv(find_dotenv(usecwd=True) or find_dotenv())

# Per-provider defaults: base URL, which env var holds the key, and the
# default fast/large models. Free-tier friendly models chosen for both.
_PROVIDER_DEFAULTS = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "key_env": "GROQ_API_KEY",
        "fast": "openai/gpt-oss-20b",
        "large": "openai/gpt-oss-120b",
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "key_env": "OPENROUTER_API_KEY",
        "fast": "openrouter/free",
        "large": "openrouter/free",
    },
}

_client: Optional[OpenAI] = None


def _resolve_provider() -> str:
    """Return the configured provider name, defaulting to groq."""
    provider = (os.getenv("LLM_PROVIDER") or "groq").strip().lower()
    return provider if provider in _PROVIDER_DEFAULTS else "groq"


def get_provider() -> str:
    """Public accessor for the active provider name."""
    return _resolve_provider()


def get_client() -> OpenAI:
    """
    Return a singleton OpenAI-compatible client pointed at the configured
    provider. Falls back to any available key if the provider-specific one
    is missing, so a single key still works after switching providers.
    """
    global _client
    if _client is not None:
        return _client

    provider = _resolve_provider()
    cfg = _PROVIDER_DEFAULTS[provider]

    api_key = (
        os.getenv(cfg["key_env"])
        or os.getenv("GROQ_API_KEY")
        or os.getenv("OPENROUTER_API_KEY")
    )

    extra_headers = {}
    if provider == "openrouter":
        # OpenRouter recommends identifying the app; optional but polite.
        extra_headers = {
            "HTTP-Referer": "http://localhost:3000",
            "X-Title": "Nova Mock Interviewer",
        }

    _client = OpenAI(
        api_key=api_key,
        base_url=cfg["base_url"],
        default_headers=extra_headers,
    )
    print(f"[LLM] [OK] Client ready -- provider={provider}, base_url={cfg['base_url']}")
    return _client


def get_model(tier: str = "fast") -> str:
    """
    Return the model name for the given tier ("fast" or "large").
    Env overrides (LLM_MODEL_FAST / LLM_MODEL_LARGE) take precedence.
    """
    cfg = _PROVIDER_DEFAULTS[_resolve_provider()]
    env_key = "LLM_MODEL_FAST" if tier == "fast" else "LLM_MODEL_LARGE"
    return os.getenv(env_key, "").strip() or cfg[tier]


def complete(tier: str, messages: list, temperature: float, max_tokens: int) -> str:
    """
    Run one chat completion and return the reply text.

    Reasoning models (gpt-oss) spend part of max_tokens on hidden reasoning,
    so they get low effort plus extra headroom. An empty reply is an error,
    which lets every caller use its fallback.
    """
    model = get_model(tier)
    options = {}
    if "gpt-oss" in model and _resolve_provider() == "groq":
        options["extra_body"] = {"reasoning_effort": "low"}
    if "gpt-oss" in model or model == "openrouter/free":
        max_tokens += 1024

    response = get_client().chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        **options,
    )
    text = (response.choices[0].message.content or "").strip()
    if not text:
        raise ValueError(f"Empty reply from model {model}")
    return text

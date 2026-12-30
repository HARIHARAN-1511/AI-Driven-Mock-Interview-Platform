"""
test_rag_core.py — Regression tests for Nova's RAG grounding logic.

Covers:
  1. Entity extraction  (entity_extraction.py)
  2. Coverage-map gap detection (coverage_map.py)
  3. Depth-scoring similarity  (depth_scoring.py)

Run with:
    cd backend
    .\\venv\\Scripts\\python -m pytest test_rag_core.py -v
"""

import sys
import os
import pytest

# Make sure the backend package root is on sys.path when running from backend/
sys.path.insert(0, os.path.dirname(__file__))


# ============================================================
# 1. ENTITY EXTRACTION
# ============================================================

SAMPLE_RESUME = """
Jane Doe
Software Engineer | 4 years of experience

Experience:
  Acme Corp  (2020 - 2024)
    - Built REST APIs with FastAPI and Python
    - Deployed containerised services using Docker and Kubernetes
    - Wrote unit tests with pytest

Projects:
  Nova Interview Platform - RAG-based AI interviewer using ChromaDB, sentence-transformers
  E-commerce Dashboard  - React frontend with PostgreSQL backend

Skills: Python, TypeScript, React, PostgreSQL, Docker, Kubernetes, Git
"""

SAMPLE_JD = """
Senior Software Engineer - AI Platform

Requirements:
  - 5+ years of professional experience
  - Proficiency in Python and TypeScript
  - Experience with RAG systems and vector databases (ChromaDB, Pinecone)
  - FastAPI or Django for backend development
  - React for frontend development
  - CI/CD pipeline experience (GitHub Actions, Docker, Kubernetes)
  - PostgreSQL or another relational database
"""


class TestEntityExtraction:
    """Tests for analysis/entity_extraction.py"""

    def setup_method(self):
        from analysis.entity_extraction import extract_entities
        self.extract = extract_entities

    def test_skills_not_empty(self):
        result = self.extract(SAMPLE_RESUME)
        assert len(result["skills"]) > 0, "No skills extracted from resume"

    def test_known_skills_present(self):
        result = self.extract(SAMPLE_RESUME)
        skill_names = {s["name"] for s in result["skills"]}
        # These are explicitly mentioned in SAMPLE_RESUME
        for expected in ("Python", "React", "PostgreSQL", "Docker", "Kubernetes"):
            assert expected in skill_names, f"Expected skill '{expected}' not found; got {skill_names}"

    def test_skill_map_matches_skills_list(self):
        result = self.extract(SAMPLE_RESUME)
        for skill in result["skills"]:
            assert skill["name"] in result["skill_map"], (
                f"Skill '{skill['name']}' in skills list but missing from skill_map"
            )

    def test_years_experience_detected(self):
        result = self.extract(SAMPLE_RESUME)
        yoe = result["years_experience"]
        assert yoe is not None, "years_experience should not be None for this resume"
        assert 3 <= yoe <= 10, f"years_experience {yoe} out of expected range 3-10"

    def test_years_experience_explicit_statement(self):
        from analysis.entity_extraction import extract_years_experience
        text = "I have 7 years of professional experience building distributed systems."
        assert extract_years_experience(text) == 7

    def test_projects_extracted(self):
        result = self.extract(SAMPLE_RESUME)
        # SAMPLE_RESUME has a Projects section; at least one project should surface
        assert len(result["projects"]) > 0, "No projects extracted despite a Projects section"

    def test_empty_text_returns_defaults(self):
        result = self.extract("")
        assert result["skills"] == []
        assert result["skill_map"] == {}
        assert result["years_experience"] is None
        assert result["companies"] == []
        assert result["projects"] == []

    def test_whitespace_only_text(self):
        result = self.extract("   \n\t  ")
        assert result["skills"] == []

    def test_jd_skill_extraction(self):
        result = self.extract(SAMPLE_JD)
        skill_names = {s["name"] for s in result["skills"]}
        for expected in ("Python", "TypeScript", "FastAPI", "PostgreSQL"):
            assert expected in skill_names, f"JD skill '{expected}' not found; got {skill_names}"

    def test_jd_years_experience(self):
        result = self.extract(SAMPLE_JD)
        yoe = result["years_experience"]
        assert yoe is not None, "JD years_experience should be detected"
        assert yoe == 5, f"Expected 5 from '5+ years', got {yoe}"


# ============================================================
# 2. COVERAGE MAP -- GAP DETECTION
# ============================================================

class TestCoverageMap:
    """Tests for analysis/coverage_map.py"""

    def setup_method(self):
        from analysis.entity_extraction import extract_entities
        from analysis.coverage_map import build_coverage_map
        self.resume_entities = extract_entities(SAMPLE_RESUME)
        self.jd_entities = extract_entities(SAMPLE_JD)
        self.build = build_coverage_map

    def test_coverage_map_has_entries(self):
        result = self.build(self.resume_entities, self.jd_entities)
        assert len(result["entries"]) > 0, "Coverage map returned no entries"

    def test_matched_skills_in_both(self):
        """Skills that are in both resume and JD should appear as 'matched'."""
        result = self.build(self.resume_entities, self.jd_entities)
        matched = {e["name"] for e in result["entries"] if e["presence"] == "matched"}
        # Python is in both SAMPLE_RESUME and SAMPLE_JD
        assert "Python" in matched or len(matched) > 0, (
            f"Expected at least one matched skill; got {matched}"
        )

    def test_gap_detection(self):
        """Skills only in JD should appear as 'gap'."""
        # Pinecone is in JD but not in SAMPLE_RESUME
        result = self.build(self.resume_entities, self.jd_entities)
        gap_names = {e["name"] for e in result["entries"] if e["presence"] == "gap"}
        assert "Pinecone" in gap_names, (
            f"Expected 'Pinecone' as a gap skill; gaps found: {gap_names}"
        )

    def test_summary_structure(self):
        result = self.build(self.resume_entities, self.jd_entities)
        summary = result["summary"]
        for key in ("matched_skills", "gap_skills", "strength_skills",
                    "years_required", "years_candidate"):
            assert key in summary, f"Summary missing key '{key}'"

    def test_years_gap_entry_when_jd_requires_more(self):
        """When JD needs 5 yrs and resume shows 4, a years-gap probe should appear."""
        result = self.build(self.resume_entities, self.jd_entities, num_questions=5)
        years_entries = [e for e in result["entries"] if e["id"] == "gap:years-experience"]
        assert len(years_entries) == 1, (
            "Expected a years-experience gap entry when JD requires more YoE than resume"
        )

    def test_entries_capped(self):
        """Entries should not exceed 2x num_questions (capped at max(2*q, 10))."""
        num_questions = 5
        result = self.build(self.resume_entities, self.jd_entities, num_questions=num_questions)
        cap = max(num_questions * 2, 10)
        assert len(result["entries"]) <= cap, (
            f"Coverage map has {len(result['entries'])} entries, exceeds cap {cap}"
        )

    def test_priority_is_sequential(self):
        """Priority values should be 0..N-1 with no gaps."""
        result = self.build(self.resume_entities, self.jd_entities)
        priorities = [e["priority"] for e in result["entries"]]
        assert priorities == list(range(len(priorities))), (
            f"Priorities are not sequential 0..N-1: {priorities}"
        )

    def test_no_gaps_for_identical_resume_jd(self):
        """When resume and JD are identical, there should be no gaps."""
        from analysis.coverage_map import build_coverage_map
        same = self.resume_entities
        result = build_coverage_map(same, same)
        gap_names = [e["name"] for e in result["entries"] if e["presence"] == "gap"]
        assert gap_names == [], f"No gaps expected when resume==JD, got: {gap_names}"


# ============================================================
# 3. DEPTH SCORING
# ============================================================

class TestDepthScoring:
    """Tests for analysis/depth_scoring.py"""

    def setup_method(self):
        from analysis.depth_scoring import score_answer_depth
        self.score = score_answer_depth

    QUESTION_SOURCE = (
        "The candidate built a FastAPI REST API deployed with Docker and Kubernetes, "
        "using PostgreSQL as the primary data store and writing pytest unit tests."
    )

    ON_TOPIC_ANSWER = (
        "I built the REST API using FastAPI, which gave us automatic OpenAPI documentation. "
        "We containerised every service with Docker and orchestrated them on a Kubernetes cluster. "
        "The data was stored in PostgreSQL and we wrote comprehensive pytest unit tests to ensure "
        "reliability. The deployment pipeline used GitHub Actions to build and push images."
    )

    OFF_TOPIC_ANSWER = (
        "I enjoy cooking on weekends. My favourite dish is pasta carbonara. "
        "The weather today is nice and sunny. I went for a jog this morning."
    )

    def test_returns_expected_keys(self):
        result = self.score(self.ON_TOPIC_ANSWER, [self.QUESTION_SOURCE])
        assert "similarity" in result
        assert "depth_score" in result
        assert "length_adequacy" in result

    def test_depth_score_range(self):
        result = self.score(self.ON_TOPIC_ANSWER, [self.QUESTION_SOURCE])
        assert 0 <= result["depth_score"] <= 100, (
            f"depth_score {result['depth_score']} out of 0-100 range"
        )

    def test_on_topic_scores_higher_than_off_topic(self):
        on_result = self.score(self.ON_TOPIC_ANSWER, [self.QUESTION_SOURCE])
        off_result = self.score(self.OFF_TOPIC_ANSWER, [self.QUESTION_SOURCE])
        assert on_result["depth_score"] > off_result["depth_score"], (
            f"On-topic answer ({on_result['depth_score']}) should score higher "
            f"than off-topic ({off_result['depth_score']})"
        )

    def test_similarity_is_numeric(self):
        result = self.score(self.ON_TOPIC_ANSWER, [self.QUESTION_SOURCE])
        assert isinstance(result["similarity"], float), "similarity should be a float"

    def test_empty_answer_returns_zeros(self):
        result = self.score("", [self.QUESTION_SOURCE])
        assert result["depth_score"] == 0
        assert result["length_adequacy"] == 0
        assert result["similarity"] == 0.0

    def test_no_sources_returns_length_based_fallback(self):
        """With no source chunks, similarity=None but length_adequacy should still work."""
        result = self.score(self.ON_TOPIC_ANSWER, [])
        assert result["similarity"] is None, "similarity should be None when no sources"
        # The answer is long enough -- adequacy should be 100
        assert result["length_adequacy"] == 100

    def test_short_answer_low_adequacy(self):
        short = "Yes, I used Docker."
        result = self.score(short, [self.QUESTION_SOURCE])
        assert result["length_adequacy"] < 100, (
            "Very short answer should have length_adequacy < 100"
        )

    def test_very_short_answer_zero_adequacy(self):
        result = self.score("Yes.", [self.QUESTION_SOURCE])
        assert result["length_adequacy"] == 0, "Single-word answer should have 0 adequacy"


# ============================================================
# Main runner (for running without pytest)
# ============================================================

if __name__ == "__main__":
    import subprocess
    subprocess.run(
        [sys.executable, "-m", "pytest", __file__, "-v"],
        cwd=os.path.dirname(__file__),
    )


# ============================================================
# 4. REGRESSIONS
# ============================================================

def test_empty_document_has_no_chunks():
    from analysis.chunking import chunk_resume
    assert chunk_resume("   ") == []


def test_name_is_not_a_project_without_projects_heading():
    from analysis.entity_extraction import extract_projects
    assert extract_projects("Asha Rao\nStaff nurse at City Hospital") == []


def test_interview_is_padded_for_any_profession():
    from analysis.interview_session import _pad_coverage
    entries = _pad_coverage([], 5)
    assert len(entries) == 5
    assert all(e["presence"] == "general" and e["question"] for e in entries)


def test_typed_answer_has_no_speaking_pace():
    from analysis.audio_analysis import analyze_delivery
    assert analyze_delivery([], "one two three four", None)["words_per_minute"] is None

"""
coverage_map.py — Diff resume entities against JD entities to produce a
prioritized list of interview probe targets.

This is what makes Nova's questions grounded rather than generic:

    GAPS      (JD requires it, resume doesn't show it)  -> probe FIRST.
                  The interviewer must test whether the candidate really
                  has this skill even though the resume hides it.
    MATCHED   (in both)                                 -> probe depth.
                  Verify the claimed experience is real and deep.
    PROJECTS  (named resume projects)                   -> probe specifics.
                  Ground behavioral questions in actual work.

Entries are capped at ~2x the question count so short interviews stay
focused on the highest-signal targets.

Public API:
    build_coverage_map(resume_entities, jd_entities, num_questions=5)
        -> {"entries": [...], "summary": {...}}
"""

from typing import Dict, List


def _skill_entry(name: str, category: str, presence: str,
                 jd_count: int, resume_count: int, priority: int) -> Dict:
    return {
        "id": f"{presence}:{name.lower()}",
        "name": name,
        "category": category,
        "presence": presence,          # "gap" | "matched" | "project"
        "priority": priority,
        "jd_count": jd_count,
        "resume_count": resume_count,
    }


def build_coverage_map(
    resume_entities: Dict,
    jd_entities: Dict,
    num_questions: int = 5,
) -> Dict:
    """
    Build the prioritized probe list.

    Args:
        resume_entities: output of entity_extraction.extract_entities(resume)
        jd_entities:     output of entity_extraction.extract_entities(jd)
        num_questions:   planned main-question count (caps the map size)

    Returns:
        {
          "entries": [ {id, name, category, presence, priority,
                        jd_count, resume_count}, ... ]  # priority 0 = first
          "summary": {matched_skills, gap_skills, strength_skills,
                      years_required, years_candidate}
        }
    """
    resume_map: Dict[str, Dict] = resume_entities.get("skill_map", {})
    jd_map: Dict[str, Dict] = jd_entities.get("skill_map", {})

    all_names = set(resume_map.keys()) | set(jd_map.keys())

    matched: List[Dict] = []
    gaps: List[Dict] = []
    strengths: List[str] = []

    for name in all_names:
        r = resume_map.get(name)
        j = jd_map.get(name)
        category = (j or r)["category"]
        r_count = r["count"] if r else 0
        j_count = j["count"] if j else 0

        if r and j:
            matched.append(_skill_entry(name, category, "matched",
                                        j_count, r_count, 0))
        elif j and not r:
            gaps.append(_skill_entry(name, category, "gap",
                                     j_count, 0, 0))
        else:
            strengths.append(name)

    # --- Ordering -------------------------------------------------------
    # Gaps first, most prominent-in-JD first (JD mentions it repeatedly ->
    # clearly central to the role). Then matched skills by combined weight.
    gaps.sort(key=lambda e: (-e["jd_count"], e["name"]))
    matched.sort(key=lambda e: (-(e["jd_count"] + e["resume_count"]), e["name"]))

    entries: List[Dict] = []

    # Years-of-experience gap becomes an explicit probe target when the JD
    # demands more seniority than the resume demonstrates.
    jd_years = jd_entities.get("years_experience")
    resume_years = resume_entities.get("years_experience")
    years_gap_entry = None
    if jd_years and (resume_years is None or resume_years < jd_years):
        years_gap_entry = {
            "id": "gap:years-experience",
            "name": f"{jd_years}+ years of professional experience",
            "category": "Experience",
            "presence": "gap",
            "priority": 0,
            "jd_count": jd_years,
            "resume_count": resume_years or 0,
        }
        entries.append(years_gap_entry)

    entries.extend(gaps)
    entries.extend(matched)

    # Named resume projects ground behavioral questions — append after the
    # skill probes so they fill remaining slots.
    for i, project in enumerate(resume_entities.get("projects", [])[:4]):
        entries.append({
            "id": f"project:{project.lower()[:40]}",
            "name": project,
            "category": "Project",
            "presence": "project",
            "priority": 0,
            "jd_count": 0,
            "resume_count": 1 + (len(resume_entities.get("projects", [])) - i),
        })

    # Cap so a 5-question interview probes at most ~10 targets.
    cap = max(num_questions * 2, 10)
    entries = entries[:cap]

    # Assign final priority indices after ordering/capping.
    for idx, entry in enumerate(entries):
        entry["priority"] = idx

    summary = {
        "matched_skills": sorted(e["name"] for e in matched),
        "gap_skills": sorted(e["name"] for e in gaps),
        "strength_skills": sorted(strengths)[:15],  # resume-only, not probed
        "years_required": jd_years,
        "years_candidate": resume_years,
    }

    return {"entries": entries, "summary": summary}

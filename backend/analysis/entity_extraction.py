"""
entity_extraction.py — Extract skills, tools, projects, companies, and
experience from resume / job-description text.

Strategy (per the Nova spec):
    1. CURATED TAXONOMY + REGEX  — ~150 canonical tech skills across 7
       categories, matched via word-boundary-safe regex with alias
       normalization ("js" -> JavaScript, "k8s" -> Kubernetes).
    2. spaCy NER                 — ORG entities (companies / institutions)
       and general entity support. Degrades gracefully to regex-only mode
       if the spaCy model isn't installed.
    3. YEARS OF EXPERIENCE       — explicit "N years experience" statements
       first, then a date-range span heuristic as fallback.
    4. PROJECT NAMES             — bullet/title heuristics inside detected
       "Projects" sections.

Public API:
    extract_entities(text) -> {
        "skills":           [{"name", "category", "count"}],   # sorted by count desc
        "skill_map":        {name: {"category", "count"}},
        "years_experience": int | None,
        "companies":        [str],
        "projects":         [str],
    }
"""

import re
from typing import Dict, List, Optional

# ---------------------------------------------------------------------------
# spaCy — loaded ONCE at module level. If the model is missing we fall back
# to regex-only extraction so the pipeline never hard-fails.
# ---------------------------------------------------------------------------
try:
    import spacy
    _nlp = spacy.load("en_core_web_sm")
    print("[Entities] [OK] spaCy en_core_web_sm loaded")
except Exception as e:  # pragma: no cover
    _nlp = None
    print(f"[Entities] [FAIL] spaCy unavailable ({e}) -- using regex-only mode")

# ===========================================================================
# SKILL TAXONOMY — canonical name -> category
# ===========================================================================
SKILL_TAXONOMY: Dict[str, str] = {
    # --- Languages ---
    "Python": "Language", "JavaScript": "Language", "TypeScript": "Language",
    "Java": "Language", "C++": "Language", "C#": "Language", "Go": "Language",
    "Rust": "Language", "Ruby": "Language", "PHP": "Language",
    "Swift": "Language", "Kotlin": "Language", "Scala": "Language",
    "R": "Language", "SQL": "Language", "Bash": "Language",
    "HTML": "Language", "CSS": "Language",

    # --- Frameworks & Web ---
    "React": "Framework", "Next.js": "Framework", "Angular": "Framework",
    "Vue.js": "Framework", "Svelte": "Framework", "Node.js": "Framework",
    "Express.js": "Framework", "Django": "Framework", "Flask": "Framework",
    "FastAPI": "Framework", "Spring Boot": "Framework", "Laravel": "Framework",
    "Ruby on Rails": "Framework", "ASP.NET": "Framework",
    "GraphQL": "Framework", "REST API": "Framework", "WebSocket": "Framework",
    "Tailwind CSS": "Framework", "Bootstrap": "Framework", "Redux": "Framework",
    "jQuery": "Framework",

    # --- ML / AI ---
    "Machine Learning": "ML/AI", "Deep Learning": "ML/AI",
    "Neural Networks": "ML/AI", "PyTorch": "ML/AI", "TensorFlow": "ML/AI",
    "Keras": "ML/AI", "scikit-learn": "ML/AI", "Pandas": "ML/AI",
    "NumPy": "ML/AI", "SciPy": "ML/AI", "Hugging Face Transformers": "ML/AI",
    "LangChain": "ML/AI", "LLM": "ML/AI", "RAG": "ML/AI", "NLP": "ML/AI",
    "Computer Vision": "ML/AI", "OpenCV": "ML/AI", "spaCy": "ML/AI",
    "NLTK": "ML/AI", "XGBoost": "ML/AI", "LightGBM": "ML/AI",
    "MLflow": "ML/AI", "Weights & Biases": "ML/AI",
    "Prompt Engineering": "ML/AI", "Fine-tuning": "ML/AI",
    "Embeddings": "ML/AI", "Vector Database": "ML/AI", "ChromaDB": "ML/AI",
    "Pinecone": "ML/AI", "FAISS": "ML/AI", "Artificial Intelligence": "ML/AI",

    # --- Data ---
    "PostgreSQL": "Database", "MySQL": "Database", "SQLite": "Database",
    "MongoDB": "Database", "Redis": "Database", "Elasticsearch": "Database",
    "Cassandra": "Database", "DynamoDB": "Database", "Snowflake": "Database",
    "BigQuery": "Database", "Kafka": "Data Engineering",
    "RabbitMQ": "Data Engineering", "Spark": "Data Engineering",
    "Hadoop": "Data Engineering", "Airflow": "Data Engineering",
    "dbt": "Data Engineering", "ETL": "Data Engineering",
    "Data Warehousing": "Data Engineering", "Data Modeling": "Data Engineering",
    "Tableau": "Data Visualization", "Power BI": "Data Visualization",
    "Matplotlib": "Data Visualization", "Seaborn": "Data Visualization",
    "Data Visualization": "Data Visualization",

    # --- Cloud / DevOps ---
    "AWS": "Cloud/DevOps", "Azure": "Cloud/DevOps",
    "Google Cloud Platform": "Cloud/DevOps", "Docker": "Cloud/DevOps",
    "Kubernetes": "Cloud/DevOps", "Terraform": "Cloud/DevOps",
    "Ansible": "Cloud/DevOps", "Jenkins": "Cloud/DevOps",
    "GitHub Actions": "Cloud/DevOps", "GitLab CI/CD": "Cloud/DevOps",
    "CI/CD": "Cloud/DevOps", "Linux": "Cloud/DevOps", "Nginx": "Cloud/DevOps",
    "Apache": "Cloud/DevOps", "Serverless": "Cloud/DevOps",
    "AWS Lambda": "Cloud/DevOps", "Amazon S3": "Cloud/DevOps",
    "Amazon EC2": "Cloud/DevOps", "Microservices": "Cloud/DevOps",
    "Prometheus": "Cloud/DevOps", "Grafana": "Cloud/DevOps",
    "Datadog": "Cloud/DevOps", "Load Balancing": "Cloud/DevOps",

    # --- Tools ---
    "Git": "Tool", "GitHub": "Tool", "GitLab": "Tool", "Jira": "Tool",
    "Confluence": "Tool", "Figma": "Tool", "Postman": "Tool",
    "Swagger": "Tool", "Jest": "Tool", "React Testing Library": "Tool",
    "Cypress": "Tool", "Selenium": "Tool", "Playwright": "Tool",
    "Webpack": "Tool", "Vite": "Tool", "Babel": "Tool", "ESLint": "Tool",
    "Prettier": "Tool", "Storybook": "Tool",

    # --- Practices / Concepts ---
    "Agile": "Practice", "Scrum": "Practice", "Kanban": "Practice",
    "TDD": "Practice", "Unit Testing": "Practice",
    "Integration Testing": "Practice", "System Design": "Practice",
    "Data Structures": "Practice", "Algorithms": "Practice", "OOP": "Practice",
    "Functional Programming": "Practice", "Code Review": "Practice",
    "Mentoring": "Practice", "Technical Writing": "Practice",
    "Debugging": "Practice", "Performance Optimization": "Practice",
    "Security": "Practice", "OAuth": "Practice", "JWT": "Practice",
    "Authentication": "Practice", "Authorization": "Practice",
    "Encryption": "Practice",
}

# Alias (lowercase) -> canonical taxonomy name. The canonical name itself is
# always an implicit alias, so only deviations need listing here.
_ALIASES: Dict[str, str] = {
    "js": "JavaScript", "javascript": "JavaScript", "reactjs": "React",
    "react.js": "React", "ts": "TypeScript", "typescript": "TypeScript",
    "nodejs": "Node.js", "node": "Node.js", "nextjs": "Next.js",
    "next": "Next.js", "vue": "Vue.js", "vuejs": "Vue.js",
    "express": "Express.js", "expressjs": "Express.js",
    "rails": "Ruby on Rails", "spring": "Spring Boot",
    "dotnet": "ASP.NET", "asp.net core": "ASP.NET",
    "golang": "Go", "pytorch": "PyTorch", "tensorflow": "TensorFlow",
    "sklearn": "scikit-learn", "scikit learn": "scikit-learn",
    "hugging face": "Hugging Face Transformers", "transformers": "Hugging Face Transformers",
    "llms": "LLM", "large language model": "LLM",
    "large language models": "LLM", "gpt": "LLM", "chatgpt": "LLM",
    "openai": "LLM", "retrieval augmented generation": "RAG",
    "natural language processing": "NLP", "cv": "Computer Vision",
    "k8s": "Kubernetes", "gcp": "Google Cloud Platform",
    "google cloud": "Google Cloud Platform", "lambda": "AWS Lambda",
    "s3": "Amazon S3", "ec2": "Amazon EC2",
    "postgres": "PostgreSQL", "postgresql": "PostgreSQL",
    "mongo": "MongoDB", "mongodb": "MongoDB", "elasticsearch": "Elasticsearch",
    "airflow": "Airflow", "spark": "Spark", "kafka": "Kafka",
    "powerbi": "Power BI", "ml": "Machine Learning",
    "ai": "Artificial Intelligence", "a.i.": "Artificial Intelligence",
    "cicd": "CI/CD", "ci cd": "CI/CD", "gitlab ci": "GitLab CI/CD",
    "github actions": "GitHub Actions", "unit tests": "Unit Testing",
    "testing": "Unit Testing", "dsa": "Data Structures",
    "data structures and algorithms": "Data Structures",
    "object oriented programming": "OOP",
    "rest": "REST API", "restful": "REST API", "restful api": "REST API",
    "rest apis": "REST API", "websockets": "WebSocket",
    "tailwind": "Tailwind CSS", "tailwindcss": "Tailwind CSS",
    "storybook": "Storybook", "rtl": "React Testing Library",
}

# Precompiled regex per alias: standalone-token safe via lookarounds so that
# "C++" doesn't match inside "VC++" and "ai" doesn't match inside "OpenAI".
_ALIAS_PATTERNS: Dict[str, re.Pattern] = {}
for _alias in set(list(_ALIASES.keys()) + list(SKILL_TAXONOMY.keys())):
    _ALIAS_PATTERNS[_alias] = re.compile(
        r"(?<!\w)" + re.escape(_alias) + r"(?!\w)", re.IGNORECASE
    )

_YEARS_PATTERN = re.compile(
    r"(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?"
    r"(?:professional\s+|relevant\s+|hands[- ]on\s+|industry\s+|work\s+)?"
    r"experience",
    re.IGNORECASE,
)
_YEAR_TOKEN = re.compile(r"\b(19[89]\d|20[0-4]\d)\b")
_DATE_RANGE = re.compile(
    r"(19[89]\d|20[0-4]\d)\s*(?:-|–|—|to)\s*((?:19[89]\d|20[0-4]\d)|present)",
    re.IGNORECASE,
)

_PROJECTS_HEADING = re.compile(
    r"^\s*projects?\s*:?\s*$|^\s*(?:key|personal|selected|notable)\s+projects?\s*:?\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_ANY_HEADING = re.compile(r"^\s*[A-Z][A-Za-z /&]{2,30}\s*:?\s*$", re.MULTILINE)
_BULLET = re.compile(r"^\s*(?:[•·▪◦*-]|\d+[.)])\s*", re.MULTILINE)


# ===========================================================================
# SKILL EXTRACTION
# ===========================================================================

def extract_skills(text: str) -> Dict[str, Dict]:
    """
    Match every taxonomy alias against the text.

    Returns {canonical_name: {"category": str, "count": int}} where count is
    the summed occurrence count across all aliases of that skill (used later
    as a prominence signal by the coverage map).
    """
    found: Dict[str, Dict] = {}

    for alias, pattern in _ALIAS_PATTERNS.items():
        canonical = _ALIASES.get(alias, alias)
        if canonical not in SKILL_TAXONOMY:
            continue
        hits = len(pattern.findall(text))
        if hits == 0:
            continue
        if canonical in found:
            found[canonical]["count"] += hits
        else:
            found[canonical] = {"category": SKILL_TAXONOMY[canonical], "count": hits}

    return found


# ===========================================================================
# YEARS OF EXPERIENCE
# ===========================================================================

def extract_years_experience(text: str) -> Optional[int]:
    """
    Estimate years of professional experience.

    Priority:
      1. Explicit statements ("5+ years of experience") -> take the MAX.
      2. Explicit date ranges ("2019 - 2023", "2020 - present") -> take the
         MAX single span (conservative; avoids double-counting overlaps).
      3. Fallback: spread between earliest and latest year tokens, capped.
    """
    explicit = [int(m.group(1)) for m in _YEARS_PATTERN.finditer(text)]
    explicit = [y for y in explicit if 0 < y <= 45]
    if explicit:
        return max(explicit)

    spans = []
    current_year = 2026
    for m in _DATE_RANGE.finditer(text):
        start = int(m.group(1))
        end_raw = m.group(2).lower()
        end = current_year if "present" in end_raw else int(end_raw)
        span = end - start
        if 0 < span <= 45:
            spans.append(span)
    if spans:
        return max(spans)

    years = [int(y) for y in _YEAR_TOKEN.findall(text)]
    if len(years) >= 2:
        spread = max(years) - min(years)
        if 0 < spread <= 45:
            return spread
    return None


# ===========================================================================
# PROJECT NAME EXTRACTION
# ===========================================================================

def _extract_project_section(text: str) -> str:
    """Return the body of the first 'Projects' heading section, if any."""
    headings = list(_ANY_HEADING.finditer(text))
    for i, m in enumerate(headings):
        if not _PROJECTS_HEADING.match(m.group()):
            continue
        start = m.end()
        end = headings[i + 1].start() if i + 1 < len(headings) else len(text)
        return text[start:end]
    return ""


def extract_projects(text: str, max_projects: int = 8) -> List[str]:
    """
    Heuristic project-name extraction from a 'Projects' section:
    bullet leads and short standalone title lines. Falls back to scanning
    the whole document for bullet leads when no Projects heading exists.
    """
    section = _extract_project_section(text)
    source = section if section.strip() else text

    candidates: List[str] = []
    for raw_line in source.splitlines():
        line = _BULLET.sub("", raw_line).strip()
        if not line or len(line) > 90:
            continue
        # Skip lines that look like sentences/metadata rather than titles
        if line.lower().startswith(("http", "www", "email", "phone")):
            continue
        # Truncate at common delimiters to get just the lead phrase
        lead = re.split(r"[—–:|(]|\b(?:using|with|built|developed|created)\b",
                        line, flags=re.IGNORECASE)[0].strip(" .,-–—:")
        if 4 <= len(lead) <= 70:
            candidates.append(lead)
        if len(candidates) >= max_projects:
            break

    # Dedupe preserving order
    seen, unique = set(), []
    for c in candidates:
        key = c.lower()
        if key not in seen:
            seen.add(key)
            unique.append(c)
    return unique


# ===========================================================================
# COMPANY EXTRACTION (spaCy NER)
# ===========================================================================

_ORG_NOISE = {
    "resume", "curriculum vitae", "cv", "university", "college", "inc",
    "llc", "ltd", "company", "team", "department",
}


def extract_companies(text: str, max_companies: int = 10) -> List[str]:
    """Extract ORG entities via spaCy, filtered for obvious noise."""
    if _nlp is None:
        return []
    doc = _nlp(text[:20000])  # cap work for very long docs
    companies: List[str] = []
    seen = set()
    for ent in doc.ents:
        if ent.label_ != "ORG":
            continue
        name = ent.text.strip().rstrip(",.")
        key = name.lower()
        if (
            not name
            or len(name) < 2
            or len(name) > 40
            or key in seen
            or key in _ORG_NOISE
            or any(n in key for n in _ORG_NOISE)
        ):
            continue
        seen.add(key)
        companies.append(name)
        if len(companies) >= max_companies:
            break
    return companies


# ===========================================================================
# PUBLIC COMBINED API
# ===========================================================================

def extract_entities(text: str) -> Dict:
    """
    Full entity extraction for a resume or JD.

    Returns:
        {
          "skills":           [{"name", "category", "count"}] sorted by count desc,
          "skill_map":        {name: {"category", "count"}},
          "years_experience": int | None,
          "companies":        [str],
          "projects":         [str],
        }
    """
    if not text or not text.strip():
        return {
            "skills": [], "skill_map": {}, "years_experience": None,
            "companies": [], "projects": [],
        }

    skill_map = extract_skills(text)
    skills_sorted = sorted(
        (
            {"name": name, **info}
            for name, info in skill_map.items()
        ),
        key=lambda s: (-s["count"], s["name"]),
    )

    return {
        "skills": skills_sorted,
        "skill_map": skill_map,
        "years_experience": extract_years_experience(text),
        "companies": extract_companies(text),
        "projects": extract_projects(text),
    }

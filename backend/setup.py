"""Cross-platform (including Windows) equivalent of setup.sh."""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    os.chdir(HERE)
    if not os.path.exists("venv"):
        subprocess.run([sys.executable, "-m", "venv", "venv"], check=True)
    bin_dir = "Scripts" if sys.platform == "win32" else "bin"
    python = os.path.join(HERE, "venv", bin_dir, "python")

    subprocess.run([python, "-m", "pip", "install", "-r", "requirements.txt"], check=True)
    subprocess.run([python, "-m", "spacy", "download", "en_core_web_sm"], check=True)

    print("Starting FastAPI backend on http://localhost:8000 (docs at /docs)")
    subprocess.run([python, "-m", "uvicorn", "main:app", "--reload"], check=True)


if __name__ == "__main__":
    main()

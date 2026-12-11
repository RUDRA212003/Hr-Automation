from pathlib import Path
from database.db import get_connection

UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def latest_resume():
    conn = get_connection()
    row = conn.execute("SELECT * FROM resumes ORDER BY id DESC LIMIT 1").fetchone()
    conn.close()
    return dict(row) if row else None


def remove_resume_file(filename: str):
    path = UPLOAD_DIR / filename
    if path.exists():
        path.unlink()

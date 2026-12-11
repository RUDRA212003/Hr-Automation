import shutil
import uuid
from datetime import datetime
from fastapi import APIRouter, UploadFile, File, HTTPException

from database.db import get_connection
from services.resume_service import UPLOAD_DIR, latest_resume, remove_resume_file

router = APIRouter(prefix="/resume", tags=["resume"])


@router.post("/upload")
async def upload_resume(file: UploadFile = File(...)):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are allowed.")
    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF must be 10 MB or smaller.")
    if data[:4] != b"%PDF":
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid PDF.")

    old = latest_resume()
    stored_name = f"{uuid.uuid4().hex}.pdf"
    path = UPLOAD_DIR / stored_name
    path.write_bytes(data)
    conn = get_connection()
    conn.execute(
        "INSERT INTO resumes (filename,stored_filename,size,uploaded_at) VALUES (?,?,?,?)",
        (file.filename, stored_name, len(data), datetime.now().isoformat(timespec="seconds")),
    )
    conn.commit()
    conn.close()
    if old:
        remove_resume_file(old["stored_filename"])
    return {"filename": file.filename, "size": len(data), "uploaded": True}


@router.get("")
def get_resume():
    resume = latest_resume()
    if not resume:
        raise HTTPException(status_code=404, detail="No resume uploaded")
    return resume


@router.delete("")
def delete_resume():
    resume = latest_resume()
    if not resume:
        raise HTTPException(status_code=404, detail="No resume uploaded")
    remove_resume_file(resume["stored_filename"])
    conn = get_connection()
    conn.execute("DELETE FROM resumes WHERE id=?", (resume["id"],))
    conn.commit()
    conn.close()
    return {"deleted": True}

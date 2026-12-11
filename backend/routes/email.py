import asyncio
import csv
import io
import json
import os
from pathlib import Path
from fastapi import APIRouter, HTTPException, BackgroundTasks
from fastapi.responses import StreamingResponse, Response

from database.db import get_connection
from models.schemas import EmailRequest, SettingsUpdate
from services.email_service import (
    extract_company_name,
    fetch_contacts_in_order,
    get_smtp_credentials,
    is_smtp_configured,
    personalize,
    sent_before,
    validate_smtp,
    send_emails,
)
from services.resume_service import UPLOAD_DIR, latest_resume

router = APIRouter(tags=["email"])
subscribers: set[asyncio.Queue] = set()
_send_lock = asyncio.Lock()
_sending_active = False


async def broadcast(event: dict):
    for queue in list(subscribers):
        await queue.put(event)


def _require_valid_resume() -> dict:
    resume = latest_resume()
    if not resume:
        raise HTTPException(status_code=400, detail="Please upload a PDF resume first.")
    stored_path = UPLOAD_DIR / resume["stored_filename"]
    if not stored_path.exists():
        raise HTTPException(
            status_code=400,
            detail="Resume file is missing from storage. Please re-upload your PDF resume.",
        )
    return resume


@router.post("/email/preview")
def preview_email(payload: EmailRequest):
    contacts = fetch_contacts_in_order(payload.contact_ids)
    if not contacts:
        raise HTTPException(status_code=400, detail="Select at least one valid HR contact to preview.")

    resume = _require_valid_resume()
    smtp_ready = is_smtp_configured()
    gmail_email = os.getenv("GMAIL_EMAIL", "").strip()

    previews = []
    for contact in contacts:
        company_name = extract_company_name(contact.get("company"), contact.get("email", ""))
        previews.append({
            "contact": {**contact, "company": company_name},
            "from_email": gmail_email if smtp_ready else "Not configured (check Settings)",
            "subject": personalize(payload.subject, contact),
            "title": personalize(payload.title, contact),
            "body": personalize(payload.body, contact),
            "to": contact["email"],
            "attachment": resume["filename"],
            "attachment_size": resume["size"],
            "already_sent": sent_before(contact["id"]),
        })
    return {"previews": previews, "smtp_configured": smtp_ready}


@router.post("/email/test")
def test_email(payload: EmailRequest):
    resume = _require_valid_resume()
    try:
        preview_data = preview_email(payload)
        gmail_email = validate_smtp()
        return {
            "mode": "test",
            "valid": True,
            "gmail_email": gmail_email,
            "recipient_count": len(preview_data["previews"]),
            "attachment": resume["filename"],
            "message": f"SMTP login succeeded for {gmail_email} and {len(preview_data['previews'])} preview(s) validated.",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


async def _run_send_job(payload: EmailRequest, delay: int):
    global _sending_active
    try:
        await send_emails(payload, delay, broadcast)
    finally:
        _sending_active = False


@router.post("/email/send")
async def send_email(payload: EmailRequest, background_tasks: BackgroundTasks):
    global _sending_active

    contacts = fetch_contacts_in_order(payload.contact_ids)
    if not contacts:
        raise HTTPException(status_code=400, detail="Select at least one valid HR contact.")

    _require_valid_resume()

    if not payload.allow_sent:
        already_sent = [c for c in contacts if sent_before(c["id"])]
        if already_sent:
            names = ", ".join(f"{c['name']} ({c['email']})" for c in already_sent[:3])
            suffix = f" and {len(already_sent) - 3} more" if len(already_sent) > 3 else ""
            raise HTTPException(
                status_code=409,
                detail=f"Already sent to: {names}{suffix}. Enable 'Allow resend' or deselect them.",
            )

    if not payload.test_mode:
        try:
            get_smtp_credentials()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    conn = get_connection()
    try:
        row = conn.execute("SELECT value FROM settings WHERE key='delay_seconds'").fetchone()
        delay = int(row["value"]) if row else 30
    finally:
        conn.close()

    if payload.test_mode:
        await broadcast({"type": "complete", "sent": 0, "failed": 0, "test": True})
        return {
            "started": False,
            "mode": "test",
            "message": "Test mode is enabled: no real emails were sent. Switch to Live Mode to send via Gmail SMTP.",
        }

    async with _send_lock:
        if _sending_active:
            raise HTTPException(
                status_code=409,
                detail="An email sending job is already in progress. Please wait for it to finish.",
            )
        _sending_active = True

    background_tasks.add_task(_run_send_job, payload, delay)
    return {
        "started": True,
        "mode": "live",
        "total": len(contacts),
        "message": f"Sending started for {len(contacts)} recipient(s).",
    }


@router.get("/email/send-events")
async def send_events():
    queue = asyncio.Queue()
    subscribers.add(queue)

    async def event_stream():
        try:
            yield "retry: 2000\n\n"
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            subscribers.discard(queue)

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.get("/email/history")
def email_history(search: str = "", company: str = "", status: str = "", date: str = ""):
    conn = get_connection()
    try:
        query = "SELECT * FROM email_history WHERE 1=1"
        params = []
        if search:
            query += " AND (lower(hr_name) LIKE ? OR lower(hr_email) LIKE ?)"
            params.extend([f"%{search.lower()}%", f"%{search.lower()}%"])
        if company:
            query += " AND lower(company) LIKE ?"
            params.append(f"%{company.lower()}%")
        if status:
            query += " AND lower(status)=?"
            params.append(status.lower())
        if date:
            query += " AND substr(sent_at,1,10)=?"
            params.append(date)
        query += " ORDER BY sent_at DESC, id DESC"
        return [dict(row) for row in conn.execute(query, params).fetchall()]
    finally:
        conn.close()


@router.get("/email/history/{history_id}")
def history_detail(history_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM email_history WHERE id=?", (history_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="History item not found")
        return dict(row)
    finally:
        conn.close()


@router.get("/email/history-export")
def export_history():
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM email_history ORDER BY sent_at DESC").fetchall()
    finally:
        conn.close()
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=[
            "id",
            "hr_name",
            "hr_email",
            "subject",
            "sent_at",
            "status",
            "error_message",
            "resume_filename",
            "company",
        ],
    )
    writer.writeheader()
    for row in rows:
        writer.writerow(dict(row))
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=email-history.csv"},
    )


@router.get("/settings")
def get_settings():
    conn = get_connection()
    try:
        rows = {row["key"]: row["value"] for row in conn.execute("SELECT key,value FROM settings").fetchall()}
    finally:
        conn.close()
    smtp_ready = is_smtp_configured()
    gmail_email = os.getenv("GMAIL_EMAIL", "").strip()
    gmail_password = os.getenv("GMAIL_APP_PASSWORD", "").strip()
    return {
        "gmail_email": gmail_email,
        "delay_seconds": int(rows.get("delay_seconds", "30")),
        "subject": rows.get("subject", ""),
        "title": rows.get("title", ""),
        "body": rows.get("body", ""),
        "test_mode": rows.get("test_mode", "false").lower() == "true",
        "gmail_app_password": "",
        "has_gmail_password": bool(gmail_password) and gmail_password != "your-google-app-password",
        "smtp_configured": smtp_ready,
    }


@router.put("/settings")
def update_settings(payload: SettingsUpdate):
    conn = get_connection()
    try:
        values = payload.model_dump(exclude_unset=True)
        for key in ("delay_seconds", "subject", "title", "body", "test_mode"):
            if key in values and values[key] is not None:
                value = str(values[key]).lower() if key == "test_mode" else str(values[key])
                conn.execute(
                    "INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (key, value),
                )

        cleaned_email = payload.gmail_email.strip() if payload.gmail_email else None
        cleaned_password = payload.gmail_app_password.replace(" ", "").strip() if payload.gmail_app_password else None

        if cleaned_email:
            os.environ["GMAIL_EMAIL"] = cleaned_email
        if cleaned_password:
            os.environ["GMAIL_APP_PASSWORD"] = cleaned_password

        if cleaned_email or cleaned_password:
            env_path = Path(__file__).resolve().parent.parent / ".env"
            env_values = {}
            if env_path.exists():
                for line in env_path.read_text(encoding="utf-8").splitlines():
                    if "=" in line:
                        key, value = line.split("=", 1)
                        env_values[key.strip()] = value.strip()
            if cleaned_email:
                env_values["GMAIL_EMAIL"] = cleaned_email
            if cleaned_password:
                env_values["GMAIL_APP_PASSWORD"] = cleaned_password
            env_path.write_text(
                "".join(f"{key}={value}\n" for key, value in env_values.items()),
                encoding="utf-8",
            )
        conn.commit()
    finally:
        conn.close()
    return get_settings()

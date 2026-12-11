import asyncio
import html
import os
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path
from dotenv import load_dotenv

from database.db import get_connection
from services.resume_service import UPLOAD_DIR, latest_resume

PLACEHOLDER_EMAILS = {"", "your-email@gmail.com"}
PLACEHOLDER_PASSWORDS = {"", "your-google-app-password"}
ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
MULTI_PART_TLDS = {"co.in", "co.uk", "com.au", "org.in", "net.in", "co.jp", "com.sg", "ac.in"}


def extract_company_name(company: str | None, email: str = "") -> str:
    """Return company name without email domain TLD suffixes such as .com."""
    raw = (company or "").strip()
    if not raw and "@" in (email or ""):
        raw = email.split("@", 1)[1].strip()
    if "@" in raw:
        raw = raw.split("@", 1)[1].strip()
    if not raw or " " in raw or "." not in raw:
        return raw
    parts = [p for p in raw.lower().split(".") if p]
    if len(parts) >= 3 and ".".join(parts[-2:]) in MULTI_PART_TLDS:
        return parts[-3]
    if len(parts) >= 2:
        return parts[-2] if len(parts) > 2 else parts[0]
    return raw


def get_smtp_credentials() -> tuple[str, str]:
    """Return validated Gmail SMTP credentials from environment or backend/.env."""
    if ENV_PATH.exists():
        load_dotenv(ENV_PATH, override=True)
    gmail_email = os.getenv("GMAIL_EMAIL", "").strip()
    gmail_password = os.getenv("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    if gmail_email in PLACEHOLDER_EMAILS or gmail_password in PLACEHOLDER_PASSWORDS:
        raise ValueError(
            "Gmail SMTP credentials are not configured. Update backend/.env or Settings with your Gmail address and 16-character App Password."
        )
    return gmail_email, gmail_password


def is_smtp_configured() -> bool:
    try:
        get_smtp_credentials()
        return True
    except ValueError:
        return False


def personalize(text: str, contact: dict) -> str:
    name = contact.get("name", "")
    email = contact.get("email", "")
    company = extract_company_name(contact.get("company"), email)
    return (
        (text or "")
        .replace("{first_name}", name)
        .replace("{name}", name)
        .replace("{email}", email)
        .replace("{company}", company)
    )


def build_message(contact: dict, subject: str, title: str, body: str, sender_email: str | None = None):
    resume = latest_resume()
    if not resume:
        raise ValueError("Please upload a PDF resume first.")

    stored_path = UPLOAD_DIR / resume["stored_filename"]
    if not stored_path.exists():
        raise FileNotFoundError("Uploaded resume PDF file is missing on disk. Please re-upload your resume.")

    from_email = sender_email or os.getenv("GMAIL_EMAIL", "").strip()
    if not from_email or from_email in PLACEHOLDER_EMAILS:
        raise ValueError("Gmail sender email is not configured.")

    personalized_subject = personalize(subject, contact)
    personalized_title = personalize(title, contact).strip()
    personalized_body = personalize(body, contact)

    msg = EmailMessage()
    msg["From"] = from_email
    msg["To"] = contact["email"]
    msg["Subject"] = personalized_subject

    escaped_body = html.escape(personalized_body).replace("\r\n", "\n").replace("\n", "<br>")
    title_html = f"<h2 style='margin:0 0 12px 0;font-size:18px;'>{html.escape(personalized_title)}</h2>" if personalized_title else ""
    html_body = f"<div style='font-family:Arial,sans-serif;line-height:1.55;color:#18181b;'>{title_html}<div>{escaped_body}</div></div>"

    msg.set_content(personalized_body)
    msg.add_alternative(html_body, subtype="html")
    msg.add_attachment(
        stored_path.read_bytes(),
        maintype="application",
        subtype="pdf",
        filename=resume["filename"],
    )
    return msg, resume


def _open_smtp_connection(gmail_email: str, gmail_password: str, timeout: int = 30):
    try:
        server = smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=timeout)
        server.login(gmail_email, gmail_password)
        return server
    except smtplib.SMTPAuthenticationError as exc:
        raise ValueError(
            "Gmail SMTP authentication failed. Verify your Gmail address and 16-character App Password."
        ) from exc


def validate_smtp():
    gmail_email, gmail_password = get_smtp_credentials()
    with _open_smtp_connection(gmail_email, gmail_password, timeout=15):
        return gmail_email


def sent_before(contact_id: int) -> bool:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id FROM email_history WHERE contact_id=? AND status='Sent' LIMIT 1",
            (contact_id,),
        ).fetchone()
        return row is not None
    finally:
        conn.close()


def fetch_contacts_in_order(contact_ids: list[int]) -> list[dict]:
    if not contact_ids:
        return []
    conn = get_connection()
    try:
        placeholders = ",".join("?" for _ in contact_ids)
        rows = conn.execute(
            f"SELECT * FROM contacts WHERE id IN ({placeholders})",
            contact_ids,
        ).fetchall()
    finally:
        conn.close()
    by_id = {row["id"]: dict(row) for row in rows}
    seen = set()
    ordered = []
    for cid in contact_ids:
        if cid in by_id and cid not in seen:
            seen.add(cid)
            ordered.append(by_id[cid])
    return ordered


def record_history(contact: dict, subject: str, status: str, error: str | None, resume_filename: str | None):
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO email_history
            (contact_id,hr_name,hr_email,subject,sent_at,status,error_message,resume_filename,company)
            VALUES (?,?,?,?,datetime('now','localtime'),?,?,?,?)""",
            (contact["id"], contact["name"], contact["email"], subject, status, error, resume_filename, contact["company"]),
        )
        conn.execute("UPDATE contacts SET status=? WHERE id=?", (status, contact["id"]))
        conn.commit()
    finally:
        conn.close()


def _send_single_message(server, gmail_email: str, gmail_password: str, msg: EmailMessage):
    """Send message over SMTP, reconnecting once if Gmail closed an idle connection."""
    try:
        server.send_message(msg)
        return server
    except smtplib.SMTPServerDisconnected:
        try:
            server.quit()
        except Exception:
            pass
        new_server = _open_smtp_connection(gmail_email, gmail_password, timeout=30)
        new_server.send_message(msg)
        return new_server


async def send_emails(req, delay_seconds: int, progress):
    sent_count = 0
    failed_count = 0
    contacts = fetch_contacts_in_order(req.contact_ids)

    await progress({"type": "started", "total": len(contacts), "sent": 0, "failed": 0})

    if not contacts:
        await progress({"type": "complete", "sent": 0, "failed": 0, "error": "No matching contacts found."})
        return

    try:
        gmail_email, gmail_password = get_smtp_credentials()
        server = await asyncio.to_thread(_open_smtp_connection, gmail_email, gmail_password, 30)
    except Exception as exc:
        error_msg = str(exc)
        resume = latest_resume()
        resume_name = resume["filename"] if resume else None
        for contact in contacts:
            record_history(contact, personalize(req.subject, contact), "Failed", error_msg, resume_name)
        await progress({
            "type": "error",
            "error": error_msg,
            "sent": 0,
            "failed": len(contacts),
        })
        await progress({
            "type": "complete",
            "sent": 0,
            "failed": len(contacts),
            "error": error_msg,
        })
        return

    sent_ids = []
    try:
        for index, contact in enumerate(contacts):
            ov = req.overrides.get(contact["id"]) if getattr(req, "overrides", None) else None
            use_subject = ov.subject if (ov and ov.subject is not None) else req.subject
            use_title = ov.title if (ov and ov.title is not None) else req.title
            use_body = ov.body if (ov and ov.body is not None) else req.body

            await progress({
                "type": "sending",
                "index": index + 1,
                "total": len(contacts),
                "contact_id": contact["id"],
                "contact": contact["name"],
                "email": contact["email"],
                "sent": sent_count,
                "failed": failed_count,
            })
            try:
                msg, resume = build_message(contact, use_subject, use_title, use_body, sender_email=gmail_email)
                server = await asyncio.to_thread(_send_single_message, server, gmail_email, gmail_password, msg)
                record_history(contact, personalize(use_subject, contact), "Sent", None, resume["filename"])
                sent_count += 1
                sent_ids.append(contact["id"])
                await progress({
                    "type": "success",
                    "index": index + 1,
                    "total": len(contacts),
                    "contact_id": contact["id"],
                    "contact": contact["name"],
                    "email": contact["email"],
                    "sent": sent_count,
                    "failed": failed_count,
                })
            except Exception as exc:
                failed_count += 1
                resume = latest_resume()
                record_history(
                    contact,
                    personalize(use_subject, contact),
                    "Failed",
                    str(exc),
                    resume["filename"] if resume else None,
                )
                await progress({
                    "type": "failed",
                    "index": index + 1,
                    "total": len(contacts),
                    "contact_id": contact["id"],
                    "contact": contact["name"],
                    "email": contact["email"],
                    "error": str(exc),
                    "sent": sent_count,
                    "failed": failed_count,
                })
            if index < len(contacts) - 1 and delay_seconds > 0:
                await progress({
                    "type": "delay",
                    "seconds": delay_seconds,
                    "sent": sent_count,
                    "failed": failed_count,
                })
                await asyncio.sleep(delay_seconds)
    finally:
        try:
            await asyncio.to_thread(server.quit)
        except Exception:
            pass

    await progress({"type": "complete", "sent": sent_count, "failed": failed_count, "sent_ids": sent_ids})

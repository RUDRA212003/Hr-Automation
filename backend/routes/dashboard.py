from fastapi import APIRouter
from database.db import get_connection
from services.email_service import get_smtp_credentials, is_smtp_configured
from services.resume_service import latest_resume

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/stats")
def stats():
    conn = get_connection()
    try:
        total = conn.execute("SELECT COUNT(*) AS count FROM contacts").fetchone()["count"]
        selected = conn.execute("SELECT COUNT(*) AS count FROM contacts WHERE selected=1").fetchone()["count"]
        pending_contacts = conn.execute("SELECT COUNT(*) AS count FROM contacts WHERE status='Pending'").fetchone()["count"]
        sent_contacts = conn.execute("SELECT COUNT(*) AS count FROM contacts WHERE status='Sent'").fetchone()["count"]
        failed_contacts = conn.execute("SELECT COUNT(*) AS count FROM contacts WHERE status='Failed'").fetchone()["count"]
        sent = conn.execute("SELECT COUNT(*) AS count FROM email_history WHERE status='Sent'").fetchone()["count"]
        failed = conn.execute("SELECT COUNT(*) AS count FROM email_history WHERE status='Failed'").fetchone()["count"]
        recent = [dict(row) for row in conn.execute(
            "SELECT * FROM email_history ORDER BY sent_at DESC, id DESC LIMIT 8"
        ).fetchall()]
        test_mode_row = conn.execute("SELECT value FROM settings WHERE key='test_mode'").fetchone()
        delay_row = conn.execute("SELECT value FROM settings WHERE key='delay_seconds'").fetchone()
    finally:
        conn.close()

    resume = latest_resume()
    smtp_configured = is_smtp_configured()
    gmail_email = ""
    if smtp_configured:
        gmail_email, _ = get_smtp_credentials()

    return {
        "total_contacts": total,
        "selected_contacts": selected,
        "pending_emails": pending_contacts,
        "sent_contacts": sent_contacts,
        "failed_contacts": failed_contacts,
        "emails_sent": sent,
        "failed_emails": failed,
        "recent_activity": recent,
        "smtp_configured": smtp_configured,
        "gmail_email": gmail_email,
        "resume_filename": resume["filename"] if resume else None,
        "test_mode": (test_mode_row["value"].lower() == "true") if test_mode_row else True,
        "delay_seconds": int(delay_row["value"]) if delay_row else 30,
    }

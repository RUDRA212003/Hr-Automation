import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent.parent / "hr_automation.db"


def get_connection():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_connection()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                company TEXT,
                status TEXT NOT NULL DEFAULT 'Pending',
                selected INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS email_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                contact_id INTEGER,
                hr_name TEXT NOT NULL,
                hr_email TEXT NOT NULL,
                subject TEXT NOT NULL,
                sent_at TEXT NOT NULL,
                status TEXT NOT NULL,
                error_message TEXT,
                resume_filename TEXT,
                company TEXT,
                FOREIGN KEY(contact_id) REFERENCES contacts(id)
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS resumes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                size INTEGER NOT NULL,
                uploaded_at TEXT NOT NULL
            );
            """
        )
        conn.commit()

        existing_count = conn.execute("SELECT COUNT(*) AS count FROM contacts").fetchone()["count"]
        if existing_count == 0:
            seed = [
                ("Sadakath", "sadakath@progton.com"),
                ("Tinu", "tinu@nuchange.com"),
                ("Veena", "veena@fluxionbits.com"),
                ("Sandhya", "sandhya@recosenselabs.com"),
                ("Monisa", "monisa@flipkoins.com"),
                ("Archana", "archana@novelty-data.com"),
                ("Reshma", "reshma@edi5solutions.com"),
                ("Heena", "heena@pravaahconsulting.com"),
            ]
            for name, email in seed:
                domain = email.split("@", 1)[1].lower()
                company = domain.split(".")[0] if "." in domain else domain
                conn.execute(
                    "INSERT OR IGNORE INTO contacts (name,email,company,status,selected) VALUES (?,?,?,?,1)",
                    (name, email, company, "Pending"),
                )
        defaults = {
            "delay_seconds": "30",
            "test_mode": "false",
            "subject": "{first_name}, Software Engineer Application | CAE Experience | Java & AI Projects",
            "title": "Exploring Software Engineer Opportunities",
            "body": """Hi {first_name},

I'm Rudresh M, a 2026 Computer Science Engineering graduate with Software Engineer internship experience at CAE.

I have hands-on experience with Java, Spring Boot, React.js, and SQL. I've also developed Career Mock, an AI-powered voice interview platform using Groq AI and Vapi, and Rupee Tracker, an e-commerce price tracking application using Bright Data and MongoDB.

I'm actively exploring SDE-1 / Software Engineer opportunities and would appreciate it if you could consider my profile for relevant openings at your organization.

I've attached my resume for your reference.

Thank you for your time!

Best regards,
Your Name
+91 XXXXXXXXXX
your-email@gmail.com
Portfolio: https://your-portfolio.example.com
""",
        }
        for key, value in defaults.items():
            conn.execute("INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)", (key, value))
        conn.commit()
    finally:
        conn.close()

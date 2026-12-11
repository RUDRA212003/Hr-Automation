import csv
import io
import re
from fastapi import APIRouter, HTTPException, UploadFile, File
from pydantic import TypeAdapter, EmailStr, ValidationError

from models.schemas import (
    BulkContactsRequest,
    ContactCreate,
    ContactUpdate,
    SelectionUpdateRequest,
)
from database.db import get_connection
from services.email_service import extract_company_name

router = APIRouter(prefix="/contacts", tags=["contacts"])
_email_adapter = TypeAdapter(EmailStr)

TUPLE_PATTERN = re.compile(
    r"""^\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)\s*,?\s*$"""
)
ANGLE_PATTERN = re.compile(r"""^\s*([^<>]+?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*,?\s*$""")


def _validate_email(raw_email: str) -> str:
    return str(_email_adapter.validate_python(raw_email.strip())).lower()


def parse_hr_text(raw_text: str) -> tuple[list[dict], list[str]]:
    """Parse pasted HR tuples, CSV lines, or Name <email> entries."""
    parsed: list[dict] = []
    invalid: list[str] = []
    seen_emails: set[str] = set()

    for raw_line in (raw_text or "").splitlines():
        line = raw_line.strip()
        if not line or line in {"[", "]", "(", ")"}:
            continue

        name = ""
        email = ""

        tuple_match = TUPLE_PATTERN.match(line)
        if tuple_match:
            name, email = tuple_match.group(1).strip(), tuple_match.group(2).strip()
        else:
            angle_match = ANGLE_PATTERN.match(line)
            if angle_match:
                name, email = angle_match.group(1).strip().strip("\"'"), angle_match.group(2).strip()
            else:
                cleaned = line.strip("()[]").rstrip(",").strip()
                parts = [p.strip().strip("\"'") for p in re.split(r"[,;\t|]+", cleaned) if p.strip()]
                if len(parts) >= 2:
                    if "@" in parts[0] and "@" not in parts[1]:
                        email, name = parts[0], parts[1]
                    else:
                        name, email = parts[0], parts[1]
                elif len(parts) == 1 and "@" in parts[0]:
                    email = parts[0]
                    local = email.split("@", 1)[0]
                    name = re.sub(r"[._-]+", " ", local).strip().title() or "HR"
                else:
                    invalid.append(line)
                    continue

        if not name or not email:
            invalid.append(line)
            continue

        try:
            valid_email = _validate_email(email)
        except ValidationError:
            invalid.append(line)
            continue

        if valid_email in seen_emails:
            continue
        seen_emails.add(valid_email)
        company = extract_company_name(None, valid_email)
        parsed.append({"name": name, "email": valid_email, "company": company})

    return parsed, invalid


@router.get("")
def list_contacts(search: str = "", company: str = ""):
    conn = get_connection()
    try:
        query = "SELECT * FROM contacts WHERE 1=1"
        params = []
        if search:
            query += " AND (lower(name) LIKE ? OR lower(email) LIKE ?)"
            params.extend([f"%{search.lower()}%", f"%{search.lower()}%"])
        if company:
            query += " AND lower(company) LIKE ?"
            params.append(f"%{company.lower()}%")
        query += " ORDER BY id ASC"
        return [dict(row) for row in conn.execute(query, params).fetchall()]
    finally:
        conn.close()


@router.post("")
def add_contact(payload: ContactCreate):
    conn = get_connection()
    try:
        email = str(payload.email).lower()
        company = (payload.company or extract_company_name(None, email)).strip()
        cursor = conn.execute(
            "INSERT INTO contacts (name,email,company,status,selected) VALUES (?,?,?,?,?)",
            (payload.name.strip(), email, company, "Pending", int(payload.selected)),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM contacts WHERE id=?", (cursor.lastrowid,)).fetchone()
        return dict(row)
    except Exception as exc:
        raise HTTPException(status_code=409, detail="A contact with this email already exists.") from exc
    finally:
        conn.close()


@router.post("/bulk")
def bulk_upsert_contacts(payload: BulkContactsRequest):
    items: list[dict] = []
    invalid: list[str] = []

    if payload.raw_text is not None:
        parsed_items, invalid = parse_hr_text(payload.raw_text)
        items.extend(parsed_items)

    if payload.contacts:
        seen = {item["email"] for item in items}
        for c in payload.contacts:
            email = str(c.email).lower()
            if email in seen:
                continue
            seen.add(email)
            company = (c.company or extract_company_name(None, email)).strip()
            items.append({"name": c.name.strip(), "email": email, "company": company})

    if not items:
        detail = "No valid HR contacts found."
        if invalid:
            detail += f" Invalid entries: {', '.join(invalid[:3])}"
        raise HTTPException(status_code=400, detail=detail)

    conn = get_connection()
    created = 0
    updated = 0
    result_contacts = []
    try:
        if payload.replace_selection:
            conn.execute("UPDATE contacts SET selected=0")

        for item in items:
            existing = conn.execute(
                "SELECT * FROM contacts WHERE lower(email)=?", (item["email"],)
            ).fetchone()
            if existing:
                conn.execute(
                    "UPDATE contacts SET name=?, company=?, selected=1 WHERE id=?",
                    (item["name"], item["company"], existing["id"]),
                )
                updated += 1
                row = conn.execute("SELECT * FROM contacts WHERE id=?", (existing["id"],)).fetchone()
            else:
                cursor = conn.execute(
                    "INSERT INTO contacts (name,email,company,status,selected) VALUES (?,?,?,?,1)",
                    (item["name"], item["email"], item["company"], "Pending"),
                )
                created += 1
                row = conn.execute("SELECT * FROM contacts WHERE id=?", (cursor.lastrowid,)).fetchone()
            result_contacts.append(dict(row))

        conn.commit()
    finally:
        conn.close()

    return {
        "contacts": result_contacts,
        "created": created,
        "updated": updated,
        "invalid": invalid,
    }


@router.put("/selection")
def update_selection(payload: SelectionUpdateRequest):
    conn = get_connection()
    try:
        selected_int = int(payload.selected)
        if payload.contact_ids is None:
            conn.execute("UPDATE contacts SET selected=?", (selected_int,))
        elif payload.contact_ids:
            placeholders = ",".join("?" for _ in payload.contact_ids)
            conn.execute(
                f"UPDATE contacts SET selected=? WHERE id IN ({placeholders})",
                [selected_int, *payload.contact_ids],
            )
        conn.commit()
        return {"updated": True, "selected": payload.selected}
    finally:
        conn.close()


@router.put("/{contact_id}")
def update_contact(contact_id: int, payload: ContactUpdate):
    conn = get_connection()
    try:
        existing = conn.execute("SELECT * FROM contacts WHERE id=?", (contact_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Contact not found")
        values = payload.model_dump(exclude_unset=True)
        if "email" in values and values["email"] is not None:
            values["email"] = str(values["email"]).lower()
        if "name" in values and values["name"] is not None:
            values["name"] = values["name"].strip()
        if "selected" in values and values["selected"] is not None:
            values["selected"] = int(values["selected"])
        if "company" in values and values["company"] is None:
            values.pop("company")
        if not values:
            return dict(existing)
        try:
            sets = ",".join(f"{key}=?" for key in values)
            conn.execute(f"UPDATE contacts SET {sets} WHERE id=?", [*values.values(), contact_id])
            conn.commit()
            row = conn.execute("SELECT * FROM contacts WHERE id=?", (contact_id,)).fetchone()
            return dict(row)
        except Exception as exc:
            raise HTTPException(status_code=409, detail="A contact with this email already exists.") from exc
    finally:
        conn.close()


@router.delete("/{contact_id}")
def delete_contact(contact_id: int):
    conn = get_connection()
    try:
        result = conn.execute("DELETE FROM contacts WHERE id=?", (contact_id,))
        conn.commit()
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Contact not found")
        return {"deleted": True}
    finally:
        conn.close()


@router.post("/import")
async def import_contacts(file: UploadFile = File(...)):
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a CSV file.")
    raw_bytes = await file.read()
    try:
        content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw_bytes.decode("latin-1")

    reader = csv.DictReader(io.StringIO(content))
    imported = 0
    skipped = 0
    conn = get_connection()
    try:
        for row in reader:
            name = (row.get("name") or row.get("Name") or "").strip()
            email_raw = (row.get("email") or row.get("Email") or "").strip().lower()
            if not name or not email_raw:
                skipped += 1
                continue
            try:
                email = _validate_email(email_raw)
            except ValidationError:
                skipped += 1
                continue
            company = (row.get("company") or row.get("Company") or extract_company_name(None, email)).strip()
            try:
                conn.execute(
                    "INSERT INTO contacts (name,email,company,status,selected) VALUES (?,?,?,?,1)",
                    (name, email, company, "Pending"),
                )
                imported += 1
            except Exception:
                skipped += 1
        conn.commit()
    finally:
        conn.close()
    return {"imported": imported, "skipped": skipped}

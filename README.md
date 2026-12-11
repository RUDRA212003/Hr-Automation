# Hr-Automation

A full-stack React and FastAPI application for managing HR contacts, previewing personalized outreach emails, editing or removing individual drafts before sending, and sending resume-attached emails via Gmail SMTP.

## Features

- **Dashboard Overview**: Live counts of total HR contacts, pending contacts, sent emails, failed attempts, Gmail SMTP readiness, and active PDF resume status.
- **Email Sending Section**:
  - Paste HR details in tuple, CSV, or line format, for example:
    ```text
    ("Sadakath", "sadakath@progton.com"),
    ("Tinu", "tinu@nuchange.com"),
    ("Veena", "veena@fluxionbits.com"),
    ("Sandhya", "sandhya@recosenselabs.com"),
    ```
  - Supports personalization placeholders `{first_name}`, `{email}`, and `{company}` (automatically extracts the company name without domain suffixes like `.com` or `.co.in`, e.g., `google.com` -> `google`).
  - Upload and attach a PDF resume (up to 10 MB).
  - **Preview Before Sending**: Generate personalized previews in the Preview Window below, edit Subject/Title/Body per recipient, or remove any recipient from the queue.
  - **Individual or Batch Sending**: Send one previewed email at a time (auto-closing and advancing to the next recipient on success) or uncheck **Send individually** to send to all selected recipients in one run with a configurable delay.
- **HR Contacts & Email History**: Search, add, edit, delete, CSV-import contacts, and export email delivery history as CSV.

## Security Notice

- Never commit `.env`, `backend/.env`, `backend/hr_automation.db`, or uploaded resumes in `backend/uploads/`. All of these are listed in `.gitignore`.
- Use a **Gmail App Password** (16 characters) instead of your normal Google account password.

## Prerequisites

- Windows 10/11 (or macOS/Linux)
- Python 3.11+ (tested with Python 3.13)
- Node.js 20+ and npm
- A Gmail account with **2-Step Verification** enabled and a **Gmail App Password**

## Quick Start (Windows Double-Click)

Double-click **`start-app.bat`** in the project root folder (`R:\HR Email Automation\start-app.bat`).
It automatically frees any existing `8000`/`5173` processes, starts both the FastAPI backend and Vite frontend in separate windows, and opens `http://localhost:5173` in your browser.

## Setup Guide

### 1. Clone the Repository

```powershell
git clone https://github.com/RUDRA212003/Hr-Automation.git
cd Hr-Automation
```

### 2. Create Your Gmail App Password

1. Open your Google Account and go to **Security**.
2. Enable **2-Step Verification** if it is not already enabled.
3. Open **App passwords**, create a new app password (e.g., `Mail`), and copy the 16-character password.

### 3. Configure Backend & Credentials

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and add your own Gmail address and App Password:

```env
GMAIL_EMAIL=your-email@gmail.com
GMAIL_APP_PASSWORD=your-16-char-app-password
```

Start the FastAPI backend:

```powershell
python -m uvicorn main:app --reload --port 8000
```

### 4. Configure & Start Frontend

Open a second PowerShell terminal in the project root:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Usage Workflow

1. Confirm **Gmail SMTP Ready** in the header (or configure credentials in **Settings** / `backend/.env`).
2. Open **Email Sending** from the sidebar.
3. Paste HR tuples/emails under **1. HR Email Details** and click **Set Recipients** (or add individually).
4. Customize Subject, Title, Body (`{first_name}`, `{company}`, `{email}`), and upload your PDF resume.
5. Click **Preview Emails** (and optionally **Test SMTP**).
6. Review each email in the **Email Preview Window** — use **Edit Preview** or **Remove** as needed.
7. Below the preview window, choose **Send individually (1 email at a time)** or uncheck it for batch sending, then click **Send**.

## API Endpoints

- `GET /api/health` — Backend health check
- `GET /api/dashboard/stats` — Dashboard metrics & SMTP/resume status
- `GET/POST /api/contacts`, `PUT/DELETE /api/contacts/{id}`, `POST /api/contacts/bulk`, `PUT /api/contacts/selection`, `POST /api/contacts/import`
- `POST /api/resume/upload`, `GET/DELETE /api/resume`
- `POST /api/email/preview`, `POST /api/email/test`, `POST /api/email/send`, `GET /api/email/send-events`
- `GET /api/email/history`, `GET /api/email/history-export`
- `GET/PUT /api/settings`

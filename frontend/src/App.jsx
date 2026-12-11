import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import {
  LayoutDashboard, Users, Send, History, Settings, Search, Plus, UploadCloud,
  Trash2, Edit3, Check, X, Eye, Download, Mail, AlertTriangle, RefreshCw, Menu,
  ChevronLeft, ChevronRight, Clock, ShieldCheck, FileText, Sparkles
} from 'lucide-react'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000/api'
const api = axios.create({ baseURL: API_BASE })

const SAMPLE_HR_TUPLES = `("Sadakath", "sadakath@progton.com"),
("Tinu", "tinu@nuchange.com"),
("Veena", "veena@fluxionbits.com"),
("Sandhya", "sandhya@recosenselabs.com"),`

const defaultBody = `Hi {first_name},

I'm Rudresh M, a 2026 Computer Science Engineering graduate with Software Engineer internship experience at CAE.

I have hands-on experience with Java, Spring Boot, React.js, and SQL. I've also developed Career Mock, an AI-powered voice interview platform using Groq AI and Vapi, and Rupee Tracker, an e-commerce price tracking application using Bright Data and MongoDB.

I'm actively exploring SDE-1 / Software Engineer opportunities and would appreciate it if you could consider my profile for relevant openings at your organization.

I've attached my resume for your reference.

Thank you for your time!

Best regards,
Your Name
+91 XXXXXXXXXX
your-email@gmail.com
Portfolio: https://your-portfolio.example.com`

const nav = [
  ['overview', 'Dashboard', LayoutDashboard],
  ['sending', 'Email Sending', Send],
  ['contacts', 'HR Contacts', Users],
  ['history', 'Email History', History],
  ['settings', 'Settings', Settings],
]

function extractError(err, fallback = 'Something went wrong') {
  const detail = err?.response?.data?.detail
  if (!detail) return err?.message || fallback
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail.map((item) => item?.msg || JSON.stringify(item)).join('; ')
  }
  return fallback
}

const MULTI_PART_TLDS = new Set(['co.in', 'co.uk', 'com.au', 'org.in', 'net.in', 'co.jp', 'com.sg', 'ac.in'])

function extractCompanyName(company, email = '') {
  let raw = (company || '').trim()
  if (!raw && (email || '').includes('@')) {
    raw = email.split('@')[1].trim()
  }
  if (raw.includes('@')) {
    raw = raw.split('@')[1].trim()
  }
  if (!raw || raw.includes(' ') || !raw.includes('.')) {
    return raw
  }
  const parts = raw.toLowerCase().split('.').filter(Boolean)
  if (parts.length >= 3 && MULTI_PART_TLDS.has(`${parts[parts.length - 2]}.${parts[parts.length - 1]}`)) {
    return parts[parts.length - 3]
  }
  if (parts.length >= 2) {
    return parts.length > 2 ? parts[parts.length - 2] : parts[0]
  }
  return raw
}

function parseHrTextClient(rawText) {
  const parsed = []
  const invalid = []
  const seen = new Set()
  const tupleRe = /^\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)\s*,?\s*$/
  const angleRe = /^\s*([^<>]+?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*,?\s*$/
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  for (const rawLine of (rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line === '[' || line === ']' || line === '(' || line === ')') continue

    let name = ''
    let email = ''
    const tm = line.match(tupleRe)
    if (tm) {
      name = tm[1].trim()
      email = tm[2].trim()
    } else {
      const am = line.match(angleRe)
      if (am) {
        name = am[1].trim().replace(/^["']|["']$/g, '')
        email = am[2].trim()
      } else {
        const cleaned = line.replace(/^[([ ]+|[)\], ]+$/g, '').trim()
        const parts = cleaned.split(/[,;\t|]+/).map((p) => p.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
        if (parts.length >= 2) {
          if (parts[0].includes('@') && !parts[1].includes('@')) {
            email = parts[0]
            name = parts[1]
          } else {
            name = parts[0]
            email = parts[1]
          }
        } else if (parts.length === 1 && parts[0].includes('@')) {
          email = parts[0]
          name = email.split('@')[0].replace(/[._-]+/g, ' ').trim() || 'HR'
        } else {
          invalid.push(line)
          continue
        }
      }
    }

    const lowerEmail = email.toLowerCase()
    if (!name || !emailRe.test(lowerEmail)) {
      invalid.push(line)
      continue
    }
    if (!seen.has(lowerEmail)) {
      seen.add(lowerEmail)
      parsed.push({ name, email: lowerEmail, company: extractCompanyName('', lowerEmail) })
    }
  }
  return { parsed, invalid }
}

function buildPreviewSignature(contactIds, subject, title, body, resume) {
  return JSON.stringify({
    contactIds,
    subject,
    title,
    body,
    resume: resume ? `${resume.filename}:${resume.size}` : null,
  })
}

function App() {
  const [page, setPage] = useState('overview')
  const [mobileNav, setMobileNav] = useState(false)
  const [contacts, setContacts] = useState([])
  const [stats, setStats] = useState({})
  const [history, setHistory] = useState([])
  const [resume, setResume] = useState(null)
  const [subject, setSubject] = useState('{first_name}, Software Engineer Application | CAE Experience | Java & AI Projects')
  const [title, setTitle] = useState('Exploring Software Engineer Opportunities')
  const [body, setBody] = useState(defaultBody)
  const [search, setSearch] = useState('')
  const [toast, setToast] = useState('')
  const [modal, setModal] = useState(null)
  const [sending, setSending] = useState(false)
  const [progress, setProgress] = useState(null)
  const [backendStatus, setBackendStatus] = useState('checking') // 'ok' | 'offline' | 'outdated' | 'checking'
  const [settings, setSettings] = useState({
    gmail_email: '',
    gmail_app_password: '',
    delay_seconds: 30,
    subject: '',
    title: '',
    body: '',
    has_gmail_password: false,
    smtp_configured: false,
  })

  // Email Sending section state
  const [hrInputText, setHrInputText] = useState('')
  const [hrInputDirty, setHrInputDirty] = useState(false)
  const [allowResend, setAllowResend] = useState(false)
  const [sendIndividually, setSendIndividually] = useState(true)
  const [previewState, setPreviewState] = useState(null) // { previews, signature, smtp_configured }
  const [previewOverrides, setPreviewOverrides] = useState({}) // { [contactId]: { subject, title, body } }
  const [previewIndex, setPreviewIndex] = useState(0)
  const [previewLoading, setPreviewLoading] = useState(false)

  const latestTemplateRef = useRef({ subject, title, body, resume })
  latestTemplateRef.current = { subject, title, body, resume }

  const toastTimer = useRef(null)
  const notify = (message) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 4000)
  }

  const loadContacts = async () => {
    const [a, b] = await Promise.all([api.get('/contacts'), api.get('/dashboard/stats')])
    setContacts(a.data)
    setStats(b.data)
    setBackendStatus(b.data?.smtp_configured === undefined ? 'outdated' : 'ok')
  }

  const loadResume = async () => {
    try {
      setResume((await api.get('/resume')).data)
    } catch {
      setResume(null)
    }
  }

  const loadHistory = async () => {
    setHistory((await api.get('/email/history')).data)
  }

  const loadSettings = async () => {
    const s = (await api.get('/settings')).data
    setSettings(s)
    if (s.smtp_configured === undefined) setBackendStatus('outdated')
    if (s.subject) setSubject(s.subject)
    if (s.title !== undefined) setTitle(s.title)
    if (s.body) setBody(s.body)
  }

  useEffect(() => {
    loadContacts().catch(() => {
      setBackendStatus('offline')
      notify('Unable to connect to the backend on port 8000')
    })
    loadResume()
    loadHistory().catch(() => {})
    loadSettings().catch(() => {
      setBackendStatus('offline')
    })

    const events = new EventSource(`${API_BASE}/email/send-events`)
    events.onmessage = (event) => {
      const data = JSON.parse(event.data)
      setProgress(data)
      if (data.type === 'success' && data.contact_id) {
        const sentId = data.contact_id
        api.put('/contacts/selection', { contact_ids: [sentId], selected: false }).catch(() => {})
        setContacts((items) =>
          items.map((c) => (c.id === sentId ? { ...c, selected: 0, status: 'Sent' } : c)),
        )
        setPreviewOverrides((prev) => {
          if (!prev[sentId]) return prev
          const copy = { ...prev }
          delete copy[sentId]
          return copy
        })
        setPreviewState((prev) => {
          if (!prev) return null
          const remaining = prev.previews.filter((p) => p.contact.id !== sentId)
          if (!remaining.length) {
            setPreviewIndex(0)
            return null
          }
          const { subject: s, title: t, body: b, resume: r } = latestTemplateRef.current
          const nextSig = buildPreviewSignature(
            remaining.map((p) => p.contact.id),
            s,
            t,
            b,
            r,
          )
          setPreviewIndex((idx) => Math.max(0, Math.min(idx, remaining.length - 1)))
          return { ...prev, previews: remaining, signature: nextSig }
        })
      }
      if (data.type === 'error') {
        notify(data.error || 'Email sending failed')
      }
      if (data.type === 'complete') {
        setSending(false)
        loadContacts()
        loadHistory()
        if (data.error) {
          notify(`Sending stopped: ${data.error}`)
        } else if (!data.test) {
          notify(`Finished: ${data.sent} sent, ${data.failed} failed`)
        }
      }
    }
    return () => events.close()
  }, [])

  const selected = useMemo(() => contacts.filter((c) => c.selected), [contacts])
  const filtered = useMemo(
    () =>
      contacts.filter((c) =>
        `${c.name} ${c.email} ${c.company}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [contacts, search],
  )

  const currentSignature = useMemo(
    () =>
      buildPreviewSignature(
        selected.map((c) => c.id),
        subject,
        title,
        body,
        resume,
      ),
    [selected, subject, title, body, resume],
  )

  const isPreviewCurrent = Boolean(
    previewState &&
      !hrInputDirty &&
      previewState.signature === currentSignature &&
      previewState.previews?.length > 0,
  )

  const toggle = async (contact) => {
    try {
      const r = await api.put(`/contacts/${contact.id}`, { selected: !Boolean(contact.selected) })
      setContacts((items) => items.map((item) => (item.id === contact.id ? r.data : item)))
      const statsRes = await api.get('/dashboard/stats')
      setStats(statsRes.data)
    } catch (e) {
      notify(extractError(e, 'Could not update contact selection'))
    }
  }

  const setAll = async (value) => {
    try {
      await api.put('/contacts/selection', { selected: value })
      await loadContacts()
    } catch (e) {
      notify(extractError(e, 'Could not update selection'))
    }
  }

  const saveContact = async (payload, id) => {
    try {
      if (id) await api.put(`/contacts/${id}`, payload)
      else await api.post('/contacts', payload)
      setModal(null)
      await loadContacts()
      notify(id ? 'Contact updated' : 'Contact added')
    } catch (e) {
      notify(extractError(e, 'Could not save contact'))
    }
  }

  const deleteContact = async (contact) => {
    try {
      await api.delete(`/contacts/${contact.id}`)
      await loadContacts()
      notify(`Deleted ${contact.name}`)
    } catch (e) {
      notify(extractError(e, 'Could not delete contact'))
    }
  }

  const importCsv = async (event) => {
    const file = event.target.files[0]
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      const r = await api.post('/contacts/import', form)
      await loadContacts()
      notify(`Imported ${r.data.imported} contacts (${r.data.skipped} skipped)`)
    } catch (e) {
      notify(extractError(e, 'CSV import failed'))
    } finally {
      event.target.value = ''
    }
  }

  const applyBulkHrInput = async (replaceSelection = true) => {
    if (!hrInputText.trim()) {
      notify('Paste or enter HR details first')
      return null
    }
    try {
      const r = await api.post('/contacts/bulk', {
        raw_text: hrInputText,
        replace_selection: replaceSelection,
      })
      setHrInputDirty(false)
      setPreviewState(null)
      await loadContacts()
      const totalLoaded = r.data.contacts.length
      const invalidNote = r.data.invalid?.length ? ` (${r.data.invalid.length} skipped)` : ''
      notify(`Loaded ${totalLoaded} HR recipient(s)${invalidNote}`)
      return r.data.contacts
    } catch (e) {
      notify(extractError(e, 'Could not parse HR details'))
      return null
    }
  }

  const addSingleRecipient = async (name, email) => {
    try {
      const cleanedName = name.trim()
      const cleanedEmail = email.trim().toLowerCase()
      if (!cleanedName || !cleanedEmail) {
        notify('Enter both HR name and email address')
        return false
      }
      await api.post('/contacts/bulk', {
        contacts: [{ name: cleanedName, email: cleanedEmail }],
        replace_selection: false,
      })
      setPreviewState(null)
      await loadContacts()
      notify(`Added ${cleanedName} to recipients`)
      return true
    } catch (e) {
      notify(extractError(e, 'Could not add HR recipient'))
      return false
    }
  }

  const uploadResume = async (file) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.pdf')) return notify('Only PDF resumes are allowed')
    const form = new FormData()
    form.append('file', file)
    try {
      await api.post('/resume/upload', form)
      await loadResume()
      await loadContacts()
      setPreviewState(null)
      notify('Resume uploaded successfully')
    } catch (e) {
      notify(extractError(e, 'Resume upload failed'))
    }
  }

  const removeResume = async () => {
    try {
      await api.delete('/resume')
      setResume(null)
      setPreviewState(null)
      await loadContacts()
      notify('Resume removed')
    } catch (e) {
      notify(extractError(e, 'Could not remove resume'))
    }
  }

  const generatePreview = async () => {
    let targetContacts = selected
    if (hrInputDirty && hrInputText.trim()) {
      const loaded = await applyBulkHrInput(true)
      if (!loaded) return
      targetContacts = loaded
    }

    if (!targetContacts.length) {
      notify('Add or select at least one HR recipient first')
      return
    }
    if (!resume) {
      notify('Upload a PDF resume before previewing')
      return
    }
    if (!subject.trim() || !body.trim()) {
      notify('Subject and email body are required')
      return
    }

    setPreviewLoading(true)
    try {
      const targetIds = targetContacts.map((c) => c.id)
      const r = await api.post('/email/preview', {
        contact_ids: targetIds,
        subject,
        title,
        body,
        allow_sent: allowResend,
        test_mode: false,
      })
      const sig = buildPreviewSignature(targetIds, subject, title, body, resume)
      const mergedPreviews = r.data.previews.map((p) => {
        const ov = previewOverrides[p.contact.id]
        return ov ? { ...p, ...ov, edited: true } : p
      })
      setPreviewState({
        previews: mergedPreviews,
        smtp_configured: r.data.smtp_configured,
        signature: sig,
      })
      setPreviewIndex(0)
      notify(`Preview ready below for ${r.data.previews.length} recipient(s)`)
    } catch (e) {
      notify(extractError(e, 'Could not generate preview'))
    } finally {
      setPreviewLoading(false)
    }
  }

  const runTest = async () => {
    if (!selected.length) return notify('Add or select at least one HR recipient first')
    if (!resume) return notify('Upload a PDF resume first')
    try {
      const r = await api.post('/email/test', {
        contact_ids: selected.map((c) => c.id),
        subject,
        title,
        body,
        allow_sent: allowResend,
        test_mode: false,
      })
      notify(r.data.message || 'SMTP and preview validation passed')
    } catch (e) {
      notify(extractError(e, 'Test validation failed'))
    }
  }

  const sendEmails = async (overrideContactIds = null) => {
    if (!isPreviewCurrent) {
      notify('Please click Preview Emails and review the preview window below before sending')
      return
    }
    const previewsList = previewState?.previews || []
    const currentPreview = previewsList[Math.min(previewIndex, Math.max(previewsList.length - 1, 0))]
    const targetIds = Array.isArray(overrideContactIds)
      ? overrideContactIds
      : sendIndividually && currentPreview
        ? [currentPreview.contact.id]
        : selected.map((c) => c.id)

    if (!targetIds.length) {
      notify('No recipient selected to send')
      return
    }

    const relevantOverrides = {}
    for (const id of targetIds) {
      if (previewOverrides[id]) {
        relevantOverrides[id] = previewOverrides[id]
      }
    }

    setSending(true)
    setProgress({ type: 'started', sent: 0, failed: 0, total: targetIds.length })
    try {
      const r = await api.post('/email/send', {
        contact_ids: targetIds,
        subject,
        title,
        body,
        allow_sent: allowResend,
        test_mode: false,
        overrides: relevantOverrides,
      })
      notify(r.data.message)
      if (!r.data.started) {
        setSending(false)
      }
    } catch (e) {
      setSending(false)
      setProgress(null)
      notify(extractError(e, 'Unable to start email sending'))
    }
  }

  const removeFromPreview = async (contactId) => {
    try {
      await api.put(`/contacts/${contactId}`, { selected: false })
      setContacts((items) =>
        items.map((item) => (item.id === contactId ? { ...item, selected: 0 } : item)),
      )
      setPreviewOverrides((prev) => {
        if (!prev[contactId]) return prev
        const copy = { ...prev }
        delete copy[contactId]
        return copy
      })
      setPreviewState((prev) => {
        if (!prev) return null
        const remaining = prev.previews.filter((p) => p.contact.id !== contactId)
        if (!remaining.length) {
          setPreviewIndex(0)
          return null
        }
        const nextSig = buildPreviewSignature(
          remaining.map((p) => p.contact.id),
          subject,
          title,
          body,
          resume,
        )
        setPreviewIndex((idx) => Math.max(0, Math.min(idx, remaining.length - 1)))
        return { ...prev, previews: remaining, signature: nextSig }
      })
      const statsRes = await api.get('/dashboard/stats')
      setStats(statsRes.data)
      notify('Removed email from send queue')
    } catch (e) {
      notify(extractError(e, 'Could not remove recipient'))
    }
  }

  const updatePreviewItem = (contactId, updatedFields) => {
    setPreviewOverrides((prev) => ({
      ...prev,
      [contactId]: updatedFields,
    }))
    setPreviewState((prev) => {
      if (!prev) return null
      return {
        ...prev,
        previews: prev.previews.map((p) =>
          p.contact.id === contactId ? { ...p, ...updatedFields, edited: true } : p,
        ),
      }
    })
    notify('Preview changes saved')
  }

  const saveSettings = async () => {
    try {
      const r = await api.put('/settings', { ...settings, test_mode: false })
      setSettings(r.data)
      setSubject(r.data.subject || subject)
      setTitle(r.data.title ?? title)
      setBody(r.data.body || body)
      await loadContacts()
      notify('Settings saved')
    } catch (e) {
      notify(extractError(e, 'Could not save settings'))
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Mail size={18} /></div>
          <span>HR Automation</span>
        </div>
        <nav>
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              className={page === id ? 'active' : ''}
              onClick={() => {
                setPage(id)
                setMobileNav(false)
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="profile">
          <div className="avatar">HR</div>
          <div>
            <strong>HR Outreach</strong>
            <small>{settings.gmail_email || 'Gmail SMTP'}</small>
          </div>
        </div>
      </aside>

      <main>
        <header>
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(!mobileNav)}>
            <Menu size={20} />
          </button>
          <div>
            <h1>{nav.find((n) => n[0] === page)?.[1]}</h1>
            <p>Manage HR recipients, preview personalized emails, and send via Gmail SMTP</p>
          </div>
          <div className="header-actions">
            <span className={`mode-pill ${settings.smtp_configured ? 'live' : 'test'}`}>
              {settings.smtp_configured ? 'Gmail SMTP Ready' : 'SMTP Setup Needed'}
            </span>
            <button
              className="icon-button"
              title="Refresh data"
              onClick={() => {
                loadContacts().catch(() => setBackendStatus('offline'))
                loadHistory().catch(() => {})
                loadResume()
                loadSettings().catch(() => setBackendStatus('offline'))
              }}
            >
              <RefreshCw size={17} />
            </button>
          </div>
        </header>

        <div className="content">
          {backendStatus === 'offline' && (
            <div className="alert-banner error" style={{ marginBottom: 16 }}>
              <AlertTriangle size={16} />
              <span>
                Backend server is not reachable at <code>{API_BASE}</code>. Start it in <code>backend/</code> with{' '}
                <code>python -m uvicorn main:app --reload --port 8000</code> and click Refresh.
              </span>
            </div>
          )}
          {backendStatus === 'outdated' && (
            <div className="alert-banner warn" style={{ marginBottom: 16 }}>
              <AlertTriangle size={16} />
              <span>
                Backend is running an older version without updated settings/SMTP fields. Restart <code>uvicorn</code> on port 8000 and refresh.
              </span>
            </div>
          )}
          {page === 'overview' && (
            <Overview stats={stats} history={history} setPage={setPage} />
          )}

          {page === 'sending' && (
            <EmailSendingPage
              hrInputText={hrInputText}
              setHrInputText={(val) => {
                setHrInputText(val)
                setHrInputDirty(true)
              }}
              hrInputDirty={hrInputDirty}
              applyBulkHrInput={applyBulkHrInput}
              addSingleRecipient={addSingleRecipient}
              selected={selected}
              toggle={toggle}
              setAll={setAll}
              allowResend={allowResend}
              setAllowResend={setAllowResend}
              sendIndividually={sendIndividually}
              setSendIndividually={setSendIndividually}
              subject={subject}
              setSubject={setSubject}
              title={title}
              setTitle={setTitle}
              body={body}
              setBody={setBody}
              resume={resume}
              uploadResume={uploadResume}
              removeResume={removeResume}
              smtpConfigured={settings.smtp_configured}
              gmailEmail={settings.gmail_email}
              generatePreview={generatePreview}
              previewLoading={previewLoading}
              previewState={previewState}
              isPreviewCurrent={isPreviewCurrent}
              previewIndex={previewIndex}
              setPreviewIndex={setPreviewIndex}
              removeFromPreview={removeFromPreview}
              updatePreviewItem={updatePreviewItem}
              runTest={runTest}
              sendEmails={sendEmails}
              sending={sending}
              progress={progress}
              goToSettings={() => setPage('settings')}
              goToContacts={() => setPage('contacts')}
            />
          )}

          {page === 'contacts' && (
            <ContactsPage
              contacts={filtered}
              search={search}
              setSearch={setSearch}
              toggle={toggle}
              setAll={setAll}
              deleteContact={deleteContact}
              importCsv={importCsv}
              setModal={setModal}
            />
          )}

          {page === 'history' && <HistoryPage history={history} reload={loadHistory} />}

          {page === 'settings' && (
            <SettingsPage settings={settings} setSettings={setSettings} saveSettings={saveSettings} />
          )}
        </div>
      </main>

      {modal?.type === 'contact' && (
        <ContactModal contact={modal.contact} close={() => setModal(null)} save={saveContact} />
      )}

      {toast && (
        <div className="toast">
          <Check size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}

function Overview({ stats, history, setPage }) {
  const cards = [
    ['Total HR Contacts', stats.total_contacts ?? 0, `${stats.selected_contacts ?? 0} selected`, Users, ''],
    ['Pending Contacts', stats.pending_emails ?? 0, 'Awaiting outreach', Clock, 'warn'],
    ['Emails Sent', stats.emails_sent ?? 0, `${stats.sent_contacts ?? 0} unique HR reached`, Send, 'success'],
    ['Failed Attempts', stats.failed_emails ?? 0, `${stats.failed_contacts ?? 0} contacts failed`, AlertTriangle, 'danger'],
  ]

  return (
    <div className="overview">
      <div className="stats-grid">
        {cards.map(([label, value, sub, Icon, tone]) => (
          <div className="stat-card" key={label}>
            <div className={`stat-icon ${tone}`}>
              <Icon size={19} />
            </div>
            <div>
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{sub}</small>
            </div>
          </div>
        ))}
      </div>

      <div className="readiness-grid">
        <div className="readiness-card">
          <div className="readiness-info">
            <span>Gmail SMTP Account</span>
            <strong>{stats.smtp_configured ? stats.gmail_email : 'Not configured'}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`status ${stats.smtp_configured ? 'ready' : 'missing'}`}>
              {stats.smtp_configured ? 'Ready' : 'Setup Needed'}
            </span>
            <button className="secondary" onClick={() => setPage('settings')}>
              Configure
            </button>
          </div>
        </div>

        <div className="readiness-card">
          <div className="readiness-info">
            <span>Resume PDF Attachment</span>
            <strong>{stats.resume_filename || 'No PDF uploaded'}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`status ${stats.resume_filename ? 'ready' : 'missing'}`}>
              {stats.resume_filename ? 'Attached' : 'Missing'}
            </span>
            <button className="secondary" onClick={() => setPage('sending')}>
              {stats.resume_filename ? 'Change' : 'Upload'}
            </button>
          </div>
        </div>

        <div className="readiness-card">
          <div className="readiness-info">
            <span>Gmail SMTP Sending</span>
            <strong>
              Live Gmail SMTP · {stats.delay_seconds ?? 30}s delay
            </strong>
          </div>
          <button className="primary" onClick={() => setPage('sending')}>
            <Send size={14} />
            Email Sending
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Recent Activity</h2>
            <p>Latest HR email sending attempts and delivery status</p>
          </div>
          <button className="text-button" onClick={() => setPage('history')}>
            View all history
          </button>
        </div>
        {history.length ? (
          <div className="activity-list">
            {history.slice(0, 8).map((item) => (
              <div className="activity" key={item.id}>
                <div className="activity-avatar">{item.hr_name?.[0]?.toUpperCase() || 'H'}</div>
                <div className="activity-main">
                  <strong>{item.hr_name}</strong>
                  <span>{item.hr_email}</span>
                </div>
                <div className="activity-subject" title={item.subject}>
                  {item.subject}
                </div>
                <span className={`status ${item.status?.toLowerCase()}`} title={item.error_message || ''}>
                  {item.status}
                </span>
                <small>{item.sent_at}</small>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <Mail size={24} />
            <p>No email activity yet. Go to Email Sending to enter HR details, preview, and send.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function EmailSendingPage({
  hrInputText,
  setHrInputText,
  hrInputDirty,
  applyBulkHrInput,
  addSingleRecipient,
  selected,
  toggle,
  setAll,
  allowResend,
  setAllowResend,
  sendIndividually,
  setSendIndividually,
  subject,
  setSubject,
  title,
  setTitle,
  body,
  setBody,
  resume,
  uploadResume,
  removeResume,
  smtpConfigured,
  gmailEmail,
  generatePreview,
  previewLoading,
  previewState,
  isPreviewCurrent,
  previewIndex,
  setPreviewIndex,
  removeFromPreview,
  updatePreviewItem,
  runTest,
  sendEmails,
  sending,
  progress,
  goToSettings,
  goToContacts,
}) {
  const [dragging, setDragging] = useState(false)
  const [quickName, setQuickName] = useState('')
  const [quickEmail, setQuickEmail] = useState('')
  const [editingPreview, setEditingPreview] = useState(false)
  const [editDraft, setEditDraft] = useState({ subject: '', title: '', body: '' })

  const parsedInput = useMemo(() => parseHrTextClient(hrInputText), [hrInputText])
  const previews = previewState?.previews || []
  const activePreview = previews[Math.min(previewIndex, Math.max(previews.length - 1, 0))]
  const alreadySentCount = useMemo(
    () => selected.filter((c) => c.status === 'Sent').length,
    [selected],
  )

  const handleQuickAdd = async (e) => {
    e.preventDefault()
    const ok = await addSingleRecipient(quickName, quickEmail)
    if (ok) {
      setQuickName('')
      setQuickEmail('')
    }
  }

  const insertPlaceholder = (token) => {
    setBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${token}`)
  }

  return (
    <div className="sending-stack">
      {!smtpConfigured && (
        <div className="alert-banner warn">
          <AlertTriangle size={16} />
          <span>
            Gmail SMTP credentials are not configured yet. Set your Gmail address and App Password before Live sending.
          </span>
          <button className="secondary" style={{ marginLeft: 'auto', height: 30 }} onClick={goToSettings}>
            Open Settings
          </button>
        </div>
      )}

      <div className="sending-top-grid">
        {/* Left: HR Recipients Input */}
        <section className="panel form-section">
          <div className="section-header-row">
            <h2>1. HR Email Details</h2>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="secondary"
                style={{ height: 30, fontSize: 11 }}
                onClick={() => setHrInputText(SAMPLE_HR_TUPLES)}
              >
                <Sparkles size={13} />
                Load Sample
              </button>
              <button
                type="button"
                className="secondary"
                style={{ height: 30, fontSize: 11 }}
                onClick={goToContacts}
              >
                All Contacts
              </button>
            </div>
          </div>

          <p className="section-sub">
            Paste HR details as tuples, CSV, or lines (e.g. <code>("Sadakath", "sadakath@progton.com"),</code>) and load them into your recipient queue.
          </p>

          <textarea
            className="hr-tuple-input"
            value={hrInputText}
            onChange={(e) => setHrInputText(e.target.value)}
            placeholder={SAMPLE_HR_TUPLES}
          />

          <div className="parse-meta">
            <div className="parse-badges">
              {hrInputText.trim() ? (
                <>
                  <span className={`status ${parsedInput.parsed.length ? 'ready' : 'missing'}`}>
                    {parsedInput.parsed.length} valid detected
                  </span>
                  {parsedInput.invalid.length > 0 && (
                    <span className="status failed">{parsedInput.invalid.length} invalid line(s)</span>
                  )}
                </>
              ) : (
                <span style={{ color: '#71717a' }}>Or use the selected contacts below</span>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="secondary"
                style={{ height: 32, fontSize: 11 }}
                disabled={!parsedInput.parsed.length}
                onClick={() => applyBulkHrInput(false)}
              >
                Append
              </button>
              <button
                type="button"
                className="primary"
                style={{ height: 32, fontSize: 11 }}
                disabled={!parsedInput.parsed.length}
                onClick={() => applyBulkHrInput(true)}
              >
                Set Recipients ({parsedInput.parsed.length})
              </button>
            </div>
          </div>

          <form className="inline-add-row" onSubmit={handleQuickAdd}>
            <input
              placeholder="HR Name (e.g. Sadakath)"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
            />
            <input
              type="email"
              placeholder="hr@company.com"
              value={quickEmail}
              onChange={(e) => setQuickEmail(e.target.value)}
            />
            <button type="submit" className="secondary" style={{ height: 36 }}>
              <Plus size={15} />
              Add
            </button>
          </form>

          <div className="recipient-chips-wrap">
            <div className="recipient-list-head">
              <strong>Active Recipients ({selected.length})</strong>
              {selected.length > 0 && (
                <button
                  type="button"
                  className="text-button"
                  style={{ fontSize: 11 }}
                  onClick={() => setAll(false)}
                >
                  Clear selection
                </button>
              )}
            </div>

            {selected.length ? (
              <div className="recipient-chips">
                {selected.map((c) => (
                  <div className="recipient-row" key={c.id}>
                    <div className="recipient-row-main">
                      <strong>{c.name}</strong>
                      <span>
                        {c.email} · {extractCompanyName(c.company, c.email)}
                      </span>
                    </div>
                    <div className="recipient-row-actions">
                      <span className={`status ${c.status?.toLowerCase()}`}>{c.status || 'Pending'}</span>
                      <button
                        type="button"
                        className="chip-remove"
                        title="Remove from active recipients"
                        onClick={() => toggle(c)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty" style={{ minHeight: 90, padding: 12 }}>
                <p>No active recipients selected. Paste HR tuples above or select from HR Contacts.</p>
              </div>
            )}
          </div>
        </section>

        {/* Right: Email Content & Resume */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="panel form-section">
            <div className="section-header-row">
              <h2>2. Email Content</h2>
              <span className={`status ${smtpConfigured ? 'ready' : 'missing'}`}>
                {smtpConfigured ? 'Gmail SMTP Ready' : 'SMTP Not Configured'}
              </span>
            </div>

            <label>
              Subject <span style={{ fontWeight: 400, color: '#71717a', fontSize: 11 }}>(supports {'{first_name}'}, {'{company}'}, {'{email}'})</span>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>

            <label>
              Email Title (HTML Heading)
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>

            <label>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span>Email Body</span>
                <div className="placeholder-row">
                  {['{first_name}', '{email}', '{company}'].map((token) => (
                    <button
                      type="button"
                      key={token}
                      className="placeholder-chip"
                      onClick={() => insertPlaceholder(token)}
                      title={`Insert ${token}`}
                    >
                      + {token}
                    </button>
                  ))}
                </div>
              </div>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
          </section>

          <section className="panel form-section">
            <div className="section-header-row">
              <h2>3. Resume Attachment (PDF)</h2>
              {resume && <span className="status ready">Attached</span>}
            </div>
            {resume ? (
              <div className="resume-file">
                <div className="pdf-icon">PDF</div>
                <div>
                  <strong>{resume.filename}</strong>
                  <span>{Math.max(1, Math.round(resume.size / 1024))} KB</span>
                </div>
                <label className="replace-button">
                  Replace
                  <input type="file" accept=".pdf" onChange={(e) => uploadResume(e.target.files[0])} hidden />
                </label>
                <button type="button" className="icon-danger" title="Remove resume" onClick={removeResume}>
                  <Trash2 size={16} />
                </button>
              </div>
            ) : (
              <label
                className={`dropzone ${dragging ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  uploadResume(e.dataTransfer.files[0])
                }}
              >
                <UploadCloud size={26} />
                <strong>Drop your resume PDF here</strong>
                <span>PDF only, up to 10 MB</span>
                <span className="browse-button">Browse files</span>
                <input type="file" accept=".pdf" onChange={(e) => uploadResume(e.target.files[0])} hidden />
              </label>
            )}
          </section>
        </div>
      </div>

      {/* Preview Action Bar */}
      <section className="panel send-control-bar">
        <div className="send-control-left">
          <strong>Step 4. Preview Your Personalized Emails</strong>
          <span>
            {smtpConfigured
              ? `Gmail SMTP configured (${gmailEmail}) · Use {company} for company name (e.g. google.com → google)`
              : 'Configure your Gmail credentials in backend/.env or Settings before sending.'}
          </span>
        </div>

        <div className="send-actions">
          <button type="button" className="secondary" onClick={runTest} disabled={sending}>
            <ShieldCheck size={15} />
            Test SMTP
          </button>

          <button
            type="button"
            className="primary"
            onClick={generatePreview}
            disabled={previewLoading || sending}
          >
            <Eye size={15} />
            {previewLoading ? 'Generating Preview...' : isPreviewCurrent ? 'Refresh Preview' : 'Preview Emails'}
          </button>
        </div>
      </section>

      {/* Email Preview Window */}
      <section className="panel preview-window">
        <div className="preview-head">
          <div className="preview-head-left">
            <Eye size={17} />
            <h2>Email Preview Window</h2>
            {isPreviewCurrent ? (
              <span className="status ready">{previews.length} email(s) verified</span>
            ) : (
              <span className="status pending">Not previewed yet</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isPreviewCurrent && activePreview && (
              <>
                <button
                  type="button"
                  className="secondary"
                  style={{ height: 32, fontSize: 11.5 }}
                  onClick={() => {
                    if (editingPreview) {
                      setEditingPreview(false)
                    } else {
                      setEditDraft({
                        subject: activePreview.subject,
                        title: activePreview.title || '',
                        body: activePreview.body,
                      })
                      setEditingPreview(true)
                    }
                  }}
                >
                  <Edit3 size={13} />
                  {editingPreview ? 'Cancel Edit' : 'Edit Preview'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  style={{ height: 32, fontSize: 11.5, color: '#e11d48', borderColor: '#fecdd3' }}
                  disabled={sending}
                  onClick={() => {
                    setEditingPreview(false)
                    removeFromPreview(activePreview.contact.id)
                  }}
                >
                  <Trash2 size={13} />
                  Remove
                </button>
              </>
            )}

            {previews.length > 1 && isPreviewCurrent && (
              <div className="preview-nav">
                <button
                  type="button"
                  className="icon-button"
                  disabled={previewIndex === 0}
                  onClick={() => {
                    setEditingPreview(false)
                    setPreviewIndex((i) => Math.max(0, i - 1))
                  }}
                >
                  <ChevronLeft size={16} />
                </button>
                <span style={{ fontSize: 12, color: '#52525b' }}>
                  {previewIndex + 1} of {previews.length}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  disabled={previewIndex >= previews.length - 1}
                  onClick={() => {
                    setEditingPreview(false)
                    setPreviewIndex((i) => Math.min(previews.length - 1, i + 1))
                  }}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>

        {isPreviewCurrent && activePreview ? (
          <>
            {previews.length > 1 && (
              <div className="preview-tabs">
                {previews.map((item, idx) => {
                  const liveContact = selected.find((c) => c.id === item.contact.id)
                  const isSent = (liveContact?.status || item.contact.status) === 'Sent' || item.already_sent
                  return (
                    <div
                      key={item.contact.id}
                      className={`preview-tab ${idx === previewIndex ? 'active' : ''}`}
                    >
                      <button
                        type="button"
                        style={{ border: 0, background: 'transparent', color: 'inherit', padding: 0 }}
                        onClick={() => {
                          setEditingPreview(false)
                          setPreviewIndex(idx)
                        }}
                      >
                        {item.contact.name} ({item.to}){item.edited ? ' · Edited' : ''}{isSent ? ' · Sent' : ''}
                      </button>
                      <button
                        type="button"
                        className="preview-tab-close"
                        title={`Remove ${item.contact.name}`}
                        disabled={sending}
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingPreview(false)
                          removeFromPreview(item.contact.id)
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="email-preview">
              {(activePreview.already_sent || selected.find((c) => c.id === activePreview.contact.id)?.status === 'Sent') && !allowResend && (
                <div className="alert-banner warn" style={{ marginBottom: 12 }}>
                  <AlertTriangle size={15} />
                  <span>
                    {activePreview.contact.name} already received an email earlier. Check "Allow resend" below if you want to send again.
                  </span>
                </div>
              )}

              <div className="preview-meta-grid">
                <div className="recipient">
                  <span>From</span>
                  <strong>{activePreview.from_email}</strong>
                </div>
                <div className="recipient">
                  <span>To</span>
                  <strong>
                    {activePreview.contact.name} &lt;{activePreview.to}&gt;
                  </strong>
                </div>
                <div className="recipient">
                  <span>Company</span>
                  <strong>{extractCompanyName(activePreview.contact.company, activePreview.to)}</strong>
                </div>
              </div>

              {editingPreview ? (
                <div className="preview-edit-form">
                  <label>
                    Subject
                    <input
                      value={editDraft.subject}
                      onChange={(e) => setEditDraft((d) => ({ ...d, subject: e.target.value }))}
                    />
                  </label>
                  <label>
                    Title
                    <input
                      value={editDraft.title}
                      onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))}
                    />
                  </label>
                  <label>
                    Body
                    <textarea
                      value={editDraft.body}
                      onChange={(e) => setEditDraft((d) => ({ ...d, body: e.target.value }))}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setEditingPreview(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        if (!editDraft.subject.trim() || !editDraft.body.trim()) return
                        updatePreviewItem(activePreview.contact.id, {
                          subject: editDraft.subject,
                          title: editDraft.title,
                          body: editDraft.body,
                        })
                        setEditingPreview(false)
                      }}
                    >
                      <Check size={14} />
                      Save Preview
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <h3>{activePreview.subject}</h3>
                  {activePreview.title && <h4>{activePreview.title}</h4>}

                  <div className="preview-body">
                    {activePreview.body.split('\n').map((line, i) => (
                      <p key={i}>{line || '\u00a0'}</p>
                    ))}
                  </div>
                </>
              )}

              <div className="attachment">
                <div className="pdf-icon small">PDF</div>
                <FileText size={14} color="#71717a" />
                <strong>{activePreview.attachment}</strong>
                {activePreview.attachment_size ? (
                  <span style={{ color: '#71717a' }}>
                    ({Math.max(1, Math.round(activePreview.attachment_size / 1024))} KB)
                  </span>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <div className="empty">
            <Eye size={26} />
            <p>
              {hrInputDirty && hrInputText.trim()
                ? 'Your HR recipient list changed. Click "Preview Emails" above to inspect the updated emails here before sending.'
                : 'Click "Preview Emails" above to inspect every personalized email here before clicking Send below.'}
            </p>
          </div>
        )}
      </section>

      {/* Send Button Bar strictly BELOW the Preview Window */}
      <section className="panel send-control-bar">
        <div className="send-control-left">
          <strong>
            {isPreviewCurrent
              ? sendIndividually && activePreview
                ? `Individual Send: Ready for ${activePreview.contact.name} (${activePreview.to})`
                : `Batch Send: Ready for all ${previews.length} recipient(s)`
              : 'Preview the email above first to unlock sending'}
          </strong>
          <span>
            {smtpConfigured
              ? `Sending via Gmail SMTP (${gmailEmail}) · ${sendIndividually ? 'Sends only the currently previewed email' : 'Sends all selected emails at once'}`
              : 'Configure your Gmail credentials in backend/.env or Settings before sending.'}
          </span>
        </div>

        <div className="send-actions">
          <label className="resend-check">
            <input
              type="checkbox"
              checked={sendIndividually}
              onChange={(e) => setSendIndividually(e.target.checked)}
            />
            Send individually (1 email at a time)
          </label>

          {(sendIndividually
            ? activePreview && (activePreview.already_sent || selected.find((c) => c.id === activePreview.contact.id)?.status === 'Sent')
            : alreadySentCount > 0) && (
            <label className="resend-check">
              <input
                type="checkbox"
                checked={allowResend}
                onChange={(e) => setAllowResend(e.target.checked)}
              />
              Allow resend{!sendIndividually ? ` (${alreadySentCount} already sent)` : ''}
            </label>
          )}

          <button
            type="button"
            className="primary"
            onClick={() => sendEmails()}
            disabled={!isPreviewCurrent || sending}
            title={
              isPreviewCurrent
                ? sendIndividually && activePreview
                  ? `Send only to ${activePreview.contact.name}`
                  : 'Send all previewed emails now'
                : 'Click Preview Emails and inspect the preview above before sending'
            }
          >
            <Send size={15} />
            {sending
              ? 'Sending...'
              : sendIndividually && activePreview
                ? `Send Email to ${activePreview.contact.name} (1)`
                : `Send All Emails (${selected.length})`}
          </button>
        </div>
      </section>

      {/* Live Sending Progress */}
      {progress && (sending || progress.type === 'complete' || progress.type === 'error') && (
        <div className="progress-card">
          <div>
            <strong>
              {progress.type === 'complete'
                ? progress.error
                  ? `Sending stopped: ${progress.error}`
                  : progress.test
                    ? 'Test mode complete (no real emails sent)'
                    : 'Sending complete'
                : progress.type === 'delay'
                  ? `Waiting ${progress.seconds}s before next email...`
                  : progress.type === 'sending'
                    ? `Sending ${progress.index}/${progress.total}: ${progress.contact} (${progress.email})`
                    : progress.type === 'failed'
                      ? `Failed for ${progress.contact}: ${progress.error}`
                      : 'Sending emails...'}
            </strong>
            <span>
              {progress.sent ?? 0} sent · {progress.failed ?? 0} failed
            </span>
          </div>
          {progress.type === 'complete' && !progress.error && (
            <span className="status sent">Done</span>
          )}
        </div>
      )}
    </div>
  )
}

function ContactsPage({ contacts, search, setSearch, toggle, setAll, deleteContact, importCsv, setModal }) {
  return (
    <div className="panel">
      <div className="panel-head contacts-head">
        <div>
          <h2>HR Contacts</h2>
          <p>{contacts.length} contacts</p>
        </div>
        <div className="toolbar">
          <label className="import-button">
            <UploadCloud size={16} />
            Import CSV
            <input type="file" accept=".csv,text/csv" onChange={importCsv} hidden />
          </label>
          <button className="primary" onClick={() => setModal({ type: 'contact' })}>
            <Plus size={16} />
            Add Contact
          </button>
        </div>
      </div>
      <div className="table-toolbar">
        <div className="search">
          <Search size={16} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, or company..."
          />
        </div>
        <div className="selection-actions">
          <button onClick={() => setAll(true)}>Select All</button>
          <button onClick={() => setAll(false)}>Deselect All</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="check-col"></th>
              <th>HR Name</th>
              <th>Email</th>
              <th>Company</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((contact) => (
              <tr key={contact.id}>
                <td>
                  <button
                    className={`checkbox ${contact.selected ? 'checked' : ''}`}
                    onClick={() => toggle(contact)}
                  >
                    {contact.selected ? <Check size={13} /> : null}
                  </button>
                </td>
                <td>
                  <strong>{contact.name}</strong>
                </td>
                <td>{contact.email}</td>
                <td>{extractCompanyName(contact.company, contact.email)}</td>
                <td>
                  <span className={`status ${contact.status?.toLowerCase()}`}>
                    {contact.status || 'Pending'}
                  </span>
                </td>
                <td className="row-actions">
                  <button title="Edit" onClick={() => setModal({ type: 'contact', contact })}>
                    <Edit3 size={15} />
                  </button>
                  <button title="Delete" onClick={() => deleteContact(contact)}>
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function HistoryPage({ history, reload }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const filtered = history.filter(
    (item) =>
      `${item.hr_name} ${item.hr_email} ${item.company}`.toLowerCase().includes(search.toLowerCase()) &&
      (!status || item.status === status),
  )
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Email History</h2>
          <p>{history.length} send attempts</p>
        </div>
        <a className="secondary link-button" href={`${API_BASE}/email/history-export`}>
          <Download size={16} />
          Export CSV
        </a>
      </div>
      <div className="table-toolbar">
        <div className="search">
          <Search size={16} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by HR name or email..."
          />
        </div>
        <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option>Sent</option>
          <option>Failed</option>
        </select>
        <button className="icon-button" onClick={reload}>
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>HR Name</th>
              <th>Recipient</th>
              <th>Subject</th>
              <th>Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.hr_name}</strong>
                </td>
                <td>{item.hr_email}</td>
                <td className="subject-cell" title={item.subject}>
                  {item.subject}
                </td>
                <td>{item.sent_at}</td>
                <td>
                  <span className={`status ${item.status.toLowerCase()}`}>{item.status}</span>
                  {item.error_message && (
                    <span className="error-tooltip" title={item.error_message}>
                      <AlertTriangle size={14} />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function SettingsPage({ settings, setSettings, saveSettings }) {
  const set = (key, value) => setSettings((old) => ({ ...old, [key]: value }))
  return (
    <div className="settings-layout">
      <section className="panel form-section">
        <div className="section-header-row">
          <h2>Gmail Configuration</h2>
          <span className={`status ${settings.smtp_configured ? 'ready' : 'missing'}`}>
            {settings.smtp_configured ? 'Configured' : 'Not configured'}
          </span>
        </div>
        <label>
          Gmail Sender Email
          <input
            type="email"
            value={settings.gmail_email || ''}
            onChange={(e) => set('gmail_email', e.target.value)}
            placeholder="you@gmail.com"
          />
        </label>
        <label>
          Gmail App Password
          <input
            type="password"
            value={settings.gmail_app_password || ''}
            onChange={(e) => set('gmail_app_password', e.target.value)}
            placeholder={settings.has_gmail_password ? 'Saved on backend (enter to replace)' : '16-character app password'}
          />
        </label>
        <p className="security-note">
          <AlertTriangle size={15} />
          Credentials are stored only in backend/.env on the server, never in browser storage.
        </p>
      </section>

      <section className="panel form-section">
        <h2>Email Defaults</h2>
        <label>
          Sending Delay (seconds)
          <input
            type="number"
            min="0"
            max="3600"
            value={settings.delay_seconds ?? 30}
            onChange={(e) => set('delay_seconds', Number(e.target.value))}
          />
        </label>
        <label>
          Default Subject
          <input value={settings.subject || ''} onChange={(e) => set('subject', e.target.value)} />
        </label>
        <label>
          Default Title
          <input value={settings.title || ''} onChange={(e) => set('title', e.target.value)} />
        </label>
        <label>
          Default Body
          <textarea value={settings.body || ''} onChange={(e) => set('body', e.target.value)} />
        </label>
      </section>

      <div className="settings-save">
        <button className="primary" onClick={saveSettings}>
          <Check size={16} />
          Save Settings
        </button>
      </div>
    </div>
  )
}

function ContactModal({ contact, close, save }) {
  const [form, setForm] = useState({
    name: contact?.name || '',
    email: contact?.email || '',
    company: contact?.company || '',
    selected: contact?.selected ?? true,
  })
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal">
        <div className="modal-head">
          <h2>{contact ? 'Edit HR Contact' : 'Add HR Contact'}</h2>
          <button className="icon-button" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <label>
          HR Name
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          Email Address
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label>
          Company Domain
          <input
            value={form.company}
            onChange={(e) => setForm({ ...form, company: e.target.value })}
            placeholder="example.com"
          />
        </label>
        <div className="modal-actions">
          <button className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" onClick={() => save(form, contact?.id)}>
            {contact ? 'Save Changes' : 'Add Contact'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default App

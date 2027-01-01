'use client'
import { useState } from 'react'

export default function EmailReport({ week }: { week?: string }) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function send() {
    setBusy(true); setMsg('Sending…')
    const r = await fetch('/api/admin/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    setMsg(r?.ok ? 'Sent. Check your email.' : `Did not send: ${j.error || 'no answer'}`); setBusy(false)
  }
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', fontSize: 14, color: 'rgba(237,231,218,.75)' }}>
      <span>Comes to your email every Monday morning.</span>
      <button onClick={send} disabled={busy} style={{ background: 'none', border: 'none', color: '#E5A93C', fontWeight: 700, fontSize: 14, padding: '10px 0', cursor: 'pointer' }}>Email me this one now</button>
      {msg && <span role="status">{msg}</span>}
    </div>
  )
}

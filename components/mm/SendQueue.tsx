'use client'

import { useCallback, useEffect, useState } from 'react'

// Asa's phone screen: one person at a time, message already written.
// Copy + open Instagram → send there → Mark sent. ~10 seconds each.

const BG = '#021F16', CARD = 'rgba(237,231,218,.06)', LINE = 'rgba(237,231,218,.14)'
const INK = '#EDE7DA', DIM = 'rgba(237,231,218,.62)', GOLD = '#E5A93C', GREEN = '#4CAF7D', RED = '#FF7A6E', BLUE = '#8DB8FF'

type Item = {
  id: string; handle: string; first_name: string | null; temperature: 'warm' | 'cold'; source: string; sourceLabel: string
  step: string; context: string | null; last_reply: string | null; flag: string | null; message: string; dm: string
}
type Data = { ready: boolean; queue: Item[]; today?: { sent: number; coldLeft: number }; settings: { cold_paused: boolean; pause_reason: string | null } }

const STEP_LABEL: Record<string, string> = { opener: 'First message', link: 'She said yes → send link', reply: 'Answer her', d1: 'Day 1 follow-up', d3: 'Day 3 follow-up', d7: 'Day 7 last check-in', stop_ack: 'She said stop → send this, then never again' }
const ACCOUNTS = [{ id: 'lyfeupfitness', label: '@lyfeupfitness' }, { id: '_asaluke', label: '@_asaluke' }]

export default function SendQueue() {
  const [account, setAccount] = useState('lyfeupfitness')
  const [data, setData] = useState<Data | null>(null)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [replyOpen, setReplyOpen] = useState(false)
  const [reply, setReply] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async (acct: string) => {
    const r = await fetch(`/api/admin/mm?account=${acct}`, { cache: 'no-store' })
    if (!r.ok) { setErr('Could not load the queue.'); return }
    const d: Data = await r.json()
    setData(d); setMsg(d.queue[0]?.message || ''); setCopied(false); setReplyOpen(false); setReply('')
  }, [])

  useEffect(() => { load(account) }, [account, load])

  const cur = data?.queue[0]

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (!cur || busy) return
    setBusy(true); setErr('')
    const r = await fetch('/api/admin/mm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id: cur.id, step: cur.step, ...extra }) })
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error || 'That did not save. Try again.') }
    await load(account) // stay busy until the next card is on screen, so a double tap can't skip a step
    setBusy(false)
  }

  async function copyOpen() {
    if (!cur) return
    // Open first: iPhone Safari blocks a new tab opened after an await.
    window.open(cur.dm, '_blank', 'noopener')
    navigator.clipboard?.writeText(msg).catch(() => { /* older phones: long-press to copy */ })
    setCopied(true)
  }

  const btn = (bg: string, fg: string, border = 'none') => ({ height: 50, borderRadius: 12, border, background: bg, color: fg, fontWeight: 700, fontSize: 15, cursor: 'pointer', width: '100%' } as const)

  return (
    <main style={{ minHeight: '100vh', background: BG, color: INK, fontFamily: 'Inter, system-ui, sans-serif', padding: '20px 16px 40px' }}>
      <div style={{ maxWidth: 480, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h1 style={{ margin: 0, fontSize: 26 }}>Send Queue</h1>
          <a href="/admin/machine" style={{ color: GOLD, fontSize: 14 }}>Machine</a>
        </div>

        <div role="tablist" aria-label="Instagram account" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {ACCOUNTS.map((a) => (
            <button key={a.id} role="tab" aria-selected={account === a.id} onClick={() => setAccount(a.id)}
              style={{ height: 44, borderRadius: 10, border: `1px solid ${account === a.id ? GOLD : LINE}`, background: account === a.id ? 'rgba(229,169,60,.15)' : CARD, color: INK, fontWeight: 600, cursor: 'pointer' }}>
              {a.label}
            </button>
          ))}
        </div>

        {data && !data.ready && (
          <div style={{ background: CARD, border: `1px solid ${GOLD}`, borderRadius: 12, padding: 16, fontSize: 14 }}>
            One step left: run <b>055_marketing_machine.sql</b> in Supabase (it&apos;s on your Desktop). Then this screen fills up.
          </div>
        )}

        {data?.ready && (
          <div style={{ fontSize: 14, color: DIM }}>
            {data.queue.length} to send · {data.today?.sent ?? 0} sent today · {data.settings.cold_paused ? <span style={{ color: RED }}>cold paused{data.settings.pause_reason ? ` (${data.settings.pause_reason})` : ''}</span> : `${data.today?.coldLeft ?? 0} cold left today`}
          </div>
        )}

        {err && <div role="alert" style={{ color: RED, fontSize: 14 }}>{err}</div>}

        {data?.ready && !cur && (
          <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 16, padding: 24, textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>Done for now</div>
            <p style={{ color: DIM, fontSize: 14 }}>Nobody is due on this account. Add people on the Machine page, or check back after the evening follow-ups.</p>
          </div>
        )}

        {cur && (
          <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <a href={`https://instagram.com/${cur.handle}`} target="_blank" rel="noreferrer" style={{ color: INK, fontWeight: 700, fontSize: 17, textDecoration: 'none' }}>@{cur.handle}</a>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: BG, background: cur.temperature === 'warm' ? GREEN : BLUE, borderRadius: 20, padding: '3px 9px' }}>{cur.temperature}</span>
            </div>
            <div style={{ fontSize: 13, color: DIM }}>{STEP_LABEL[cur.step] || cur.step} · {cur.sourceLabel}</div>
            {cur.flag === 'health' && <div style={{ fontSize: 13, color: RED }}>Health question. Reply yourself; don&apos;t give medical advice.</div>}
            {cur.context && <div style={{ fontSize: 13, color: DIM }}>{cur.context}</div>}
            {cur.last_reply && <div style={{ fontSize: 13, background: 'rgba(141,184,255,.12)', borderRadius: 10, padding: 10 }}>She said: “{cur.last_reply}”</div>}
            <label htmlFor="mm-msg" style={{ fontSize: 12, color: DIM }}>Message (edit if you want)</label>
            <textarea id="mm-msg" value={msg} onChange={(e) => setMsg(e.target.value)} rows={7}
              style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(0,0,0,.25)', color: INK, border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, fontSize: 15, lineHeight: 1.5, fontFamily: 'inherit', resize: 'vertical' }} />
            <button onClick={copyOpen} style={btn(GOLD, BG)}>{copied ? 'Copied ✓ — paste it in Instagram' : 'Copy + open Instagram'}</button>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button disabled={busy} onClick={() => act('sent', { message: msg })} style={btn('transparent', GREEN, `1px solid ${GREEN}`)}>Mark sent</button>
              <button disabled={busy} onClick={() => act('skip')} style={btn('transparent', DIM, `1px solid ${LINE}`)}>Skip</button>
            </div>
            {!replyOpen ? (
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 14 }}>
                <button onClick={() => setReplyOpen(true)} style={{ background: 'none', border: 'none', color: GOLD, padding: '8px 0', cursor: 'pointer', fontSize: 14 }}>She replied</button>
                <button disabled={busy} onClick={() => act('signed_up')} style={{ background: 'none', border: 'none', color: GOLD, padding: '8px 0', cursor: 'pointer', fontSize: 14 }}>She signed up</button>
                <button disabled={busy} onClick={() => act('dnc')} style={{ background: 'none', border: 'none', color: RED, padding: '8px 0', cursor: 'pointer', fontSize: 14 }}>Never contact</button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="mm-reply" style={{ fontSize: 12, color: DIM }}>Paste what she said</label>
                <textarea id="mm-reply" value={reply} onChange={(e) => setReply(e.target.value)} rows={3}
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(0,0,0,.25)', color: INK, border: `1px solid ${LINE}`, borderRadius: 12, padding: 10, fontSize: 15, fontFamily: 'inherit' }} />
                <button disabled={busy || !reply.trim()} onClick={() => act('reply', { text: reply })} style={btn(GOLD, BG)}>Save reply → next step</button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  )
}

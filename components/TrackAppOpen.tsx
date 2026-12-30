'use client'

import { useEffect } from 'react'
import { captureSource, readSource } from '@/lib/traffic-source'

// Two signals:
// 1. On load, once per browser session: refresh last_active_at (the quiet-
//    user nudge signal — unchanged).
// 2. On her FIRST real tap/key press of the day: count her as a daily active
//    user (/admin/users). Bots and link previews never tap, so they never count.
// Set by the admin home page: guest visits from Asa's own browser are not users.
function isMine() {
  try { return localStorage.getItem('luf_mine') === '1' } catch { return false }
}

export default function TrackAppOpen() {
  useEffect(() => {
    captureSource()

    try {
      const key = 'luf_open_tracked'
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1')
        fetch('/api/plan/track-open', { method: 'POST' }).catch(() => {})
      }
    } catch { /* storage blocked — skip */ }

    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
    const dayKey = 'luf_active_day'
    try { if (localStorage.getItem(dayKey) === day) return } catch { /* keep going */ }

    const events = ['pointerdown', 'keydown', 'touchstart'] as const
    const onTap = () => {
      events.forEach((e) => window.removeEventListener(e, onTap))
      fetch('/api/track/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...readSource(), mine: isMine() }),
      })
        .then((r) => { if (r.ok) { try { localStorage.setItem(dayKey, day) } catch { /* ignore */ } } })
        .catch(() => {})
    }
    events.forEach((e) => window.addEventListener(e, onTap, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, onTap))
  }, [])
  return null
}

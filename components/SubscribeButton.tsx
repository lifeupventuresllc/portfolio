'use client'

import { useState } from 'react'

// Opens Stripe checkout for the $10.99/month plan.
export function useSubscribe() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function go() {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      const r = await fetch('/api/subscribe', { method: 'POST' })
      const j = await r.json()
      if (!r.ok || !j.url) throw new Error('no url')
      window.location.href = j.url
    } catch {
      setError(true)
      setBusy(false)
    }
  }
  return { go, busy, error }
}

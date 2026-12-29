'use client'

import { useEffect } from 'react'

// The app notices its own problems (2026-12-29, Asa: "is there a way the app can
// see problems without the feedback"). Three things get reported to the admin
// home: a page error, one of our own /api calls failing, and a video that would
// not play. Sentry still gets the full technical detail; this is the short list.
// Nothing is sent until she taps something, so bots never count. Never sends
// what she typed: only the kind of problem, the page, and the error text.
type Kind = 'video' | 'error' | 'server'
const NOISE = /script error|resizeobserver|aborterror|aborted|load failed|failed to fetch|networkerror|network error|extension:|chunkloaderror|loading chunk|notallowederror|not allowed by the user agent|minified react error #(418|422|423|425)|hydrat/i
const MAX = 5

export default function ProblemCatcher() {
  useEffect(() => {
    let tapped = false
    const seen = new Set<string>()
    const waiting: { kind: Kind; detail: string; screen: string }[] = []
    const original = window.fetch

    const send = (p: (typeof waiting)[number]) => {
      original.call(window, '/api/track/problem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p), keepalive: true }).catch(() => {})
    }
    const report = (kind: Kind, detail: string) => {
      const screen = window.location.pathname
      if (screen.startsWith('/admin') || !detail || NOISE.test(detail)) return
      const key = `${kind}|${screen}|${detail}`
      if (seen.has(key) || seen.size >= MAX) return
      seen.add(key)
      const p = { kind, detail: detail.slice(0, 300), screen }
      if (tapped) send(p); else waiting.push(p)
    }

    const onTap = () => { tapped = true; waiting.splice(0).forEach(send); window.removeEventListener('pointerdown', onTap); window.removeEventListener('keydown', onTap) }
    const onError = (e: ErrorEvent | Event) => {
      const el = e.target
      if (el instanceof HTMLVideoElement || el instanceof HTMLSourceElement) {
        const v = el instanceof HTMLVideoElement ? el : el.closest('video')
        const src = el instanceof HTMLVideoElement ? el.currentSrc || el.src : el.src
        if (v && src) report('video', src.split('?')[0].split('/').pop() || 'video')
      } else if (e instanceof ErrorEvent) report('error', e.message)
    }
    const onReject = (e: PromiseRejectionEvent) => report('error', e.reason instanceof Error ? e.reason.message : typeof e.reason === 'string' ? e.reason : '')
    // Page crashes that React catches (app/error.tsx) arrive here.
    const onCrash = (e: Event) => report('error', String((e as CustomEvent).detail || 'Page crashed'))

    const wrapped: typeof window.fetch = async (...args) => {
      const res = await original.apply(window, args)
      try {
        if (res.status >= 500) {
          const u = new URL(res.url || String(args[0]), window.location.href)
          if (u.origin === window.location.origin && u.pathname.startsWith('/api/')) report('server', `${u.pathname} (${res.status})`)
        }
      } catch { /* never get in the way of the real request */ }
      return res
    }
    window.fetch = wrapped
    window.addEventListener('pointerdown', onTap, { passive: true })
    window.addEventListener('keydown', onTap)
    window.addEventListener('error', onError, true) // true: video errors don't bubble
    window.addEventListener('unhandledrejection', onReject)
    window.addEventListener('luf:crash', onCrash)
    return () => {
      if (window.fetch === wrapped) window.fetch = original
      window.removeEventListener('pointerdown', onTap)
      window.removeEventListener('keydown', onTap)
      window.removeEventListener('error', onError, true)
      window.removeEventListener('unhandledrejection', onReject)
      window.removeEventListener('luf:crash', onCrash)
    }
  }, [])
  return null
}

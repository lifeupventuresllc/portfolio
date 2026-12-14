'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { hapticTap } from '@/lib/haptics'

// "Share" on the workout summary (2026-12-13): opens a clean story-size card
// she screenshots and posts. Portaled to <body> (.luf-page has a transform
// that would trap a fixed overlay).
const INK = '#EDE7DA', MUTE = 'rgba(237,231,218,.55)', LINE = 'rgba(237,231,218,.10)', GOLD = '#E5A93C'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"

export default function WorkoutShare({ title, stats }: { title: string; stats: { value: string; label: string; accent?: boolean }[] }) {
  const [open, setOpen] = useState(false)
  const cap = { fontSize: 11, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase' as const, color: MUTE }
  return (
    <>
      <button type="button" onClick={() => { hapticTap(); setOpen(true) }} className="nf-press w-full flex items-center justify-center rounded-full"
        style={{ height: 48, border: `1px solid ${LINE}`, color: INK, fontSize: 14, fontWeight: 500, background: 'transparent' }}>Share</button>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center px-5" style={{ background: 'rgba(0,0,0,.92)' }} onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full flex flex-col justify-between"
            style={{ maxWidth: 360, aspectRatio: '9 / 16', maxHeight: '78dvh', borderRadius: 28, border: `1px solid ${LINE}`, padding: '40px 28px', background: 'linear-gradient(180deg,#062a1e 0%,#021F16 50%,#01110c 100%)', color: INK }}>
            <div>
              <span style={{ ...cap, color: GOLD }}>Lyfe Up Fitness</span>
              <h2 style={{ margin: '14px 0 0', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 54, lineHeight: 0.9, textTransform: 'uppercase' }}>{title}<br />done</h2>
            </div>
            <div className="flex flex-col" style={{ gap: 20 }}>
              {stats.map((s) => (
                <div key={s.label}>
                  <span style={{ fontFamily: HEAD, fontStyle: 'italic', fontWeight: 700, fontSize: 64, lineHeight: 1, color: s.accent ? GOLD : INK }}>{s.value}</span>
                  <div style={{ ...cap, marginTop: 6 }}>{s.label}</div>
                </div>
              ))}
            </div>
            <span style={cap}>asaluke.io</span>
          </div>
          <p style={{ marginTop: 16, fontSize: 14, color: MUTE, textAlign: 'center' }}>Take a screenshot to post it to your story.</p>
          <button type="button" onClick={() => setOpen(false)} className="nf-press mt-3 rounded-full px-6" style={{ height: 44, border: `1px solid ${LINE}`, color: INK, fontSize: 14, background: 'transparent' }}>Close</button>
        </div>,
        document.body,
      )}
    </>
  )
}

'use client'

// Daily Follow-up card on My Day (lib/reflection.ts). Three taps, no typing:
// how today felt → what helped → what got in the way. Shows in the evening
// (and any time on Sunday); once saved it shrinks to a one-line "saved" strip
// with a link to her week.
import { useState } from 'react'
import Link from 'next/link'
import { FACES, HELPED, BLOCKERS } from '@/lib/reflection'

const INK = '#EDE7DA', BG = '#021F16', HOT = '#FFB21E', EMERALD = '#1EE38A', MUTE = 'rgba(237,231,218,.72)', CARD = '#0A3124'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"

type Props = { firstName: string; doneToday: boolean; daysThisWeek: number; show: boolean; sunday: boolean }

export default function ReflectCard({ firstName, doneToday, daysThisWeek, show, sunday }: Props) {
  const [step, setStep] = useState<0 | 1 | 2 | 3>(doneToday ? 3 : 0)
  const [mood, setMood] = useState<number | null>(null)
  const [helped, setHelped] = useState<string[]>([])
  const [blockers, setBlockers] = useState<string[]>([])
  const [count, setCount] = useState(daysThisWeek)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  if (!show && !doneToday && !sunday) return null

  const toggle = (list: string[], set: (v: string[]) => void, k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])

  async function save() {
    setSaving(true); setErr('')
    try {
      const r = await fetch('/api/plan/reflect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mood, helped, blockers }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not save.')
      setCount(j.daysThisWeek || count + 1); setStep(3)
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.') }
    setSaving(false)
  }

  const label = (t: string) => <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: '.16em', color: MUTE }}>{t}</span>
  const chip = (on: boolean, color: string) => ({ background: CARD, border: `2px solid ${on ? color : 'transparent'}`, color: on ? color : INK, fontSize: 14 })
  const weekLink = (
    <Link href="/plan/reflection" className="nf-press shrink-0" style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: '.1em', color: HOT }}>
      {sunday ? 'YOUR WEEK IS READY →' : 'SEE YOUR WEEK →'}
    </Link>
  )

  if (step === 3) {
    return (
      <div className="nf-rise mb-4 rounded-[20px] px-4 py-3 flex items-center justify-between gap-3" style={{ background: 'rgba(30,227,138,.08)', border: '1px solid rgba(30,227,138,.35)' }}>
        <span className="text-[14px]" style={{ color: INK }}>Saved. That&apos;s day {count} this week. 💛</span>
        {weekLink}
      </div>
    )
  }

  if (!show) {
    // Sunday morning, nothing tapped yet today: just point her to her week.
    return (
      <div className="nf-rise mb-4 rounded-[20px] px-4 py-3 flex items-center justify-between gap-3" style={{ background: 'rgba(229,169,60,.1)', borderLeft: `4px solid ${HOT}` }}>
        <span className="text-[14px]" style={{ color: INK }}>Your week, in one page.</span>
        {weekLink}
      </div>
    )
  }

  return (
    <div className="nf-rise mb-4 rounded-[22px] p-4" style={{ background: 'rgba(237,231,218,.06)' }}>
      {label(`TAP ${step + 1} OF 3`)}
      {step === 0 && (
        <>
          <p style={{ margin: '6px 0 14px', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 26, lineHeight: 1.05, color: INK }}>How did today feel, {firstName}?</p>
          <div className="flex justify-between">
            {FACES.map((f, i) => (
              <button key={f} aria-label={`Feeling ${i + 1} of 5`} onClick={() => { setMood(i + 1); setTimeout(() => setStep(1), 250) }}
                className="nf-press w-[52px] h-[52px] rounded-full flex items-center justify-center text-[27px]"
                style={{ background: CARD, border: `2px solid ${mood === i + 1 ? HOT : 'transparent'}`, boxShadow: mood === i + 1 ? '0 0 16px rgba(255,178,30,.5)' : 'none' }}>{f}</button>
            ))}
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <p style={{ margin: '6px 0 12px', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 26, lineHeight: 1.05, color: INK }}>What helped today?</p>
          <div className="flex flex-wrap gap-2 mb-4">
            {HELPED.map((h) => <button key={h.key} onClick={() => toggle(helped, setHelped, h.key)} className="nf-press rounded-full px-3.5 py-2.5" style={chip(helped.includes(h.key), EMERALD)}>{h.emoji} {h.label}</button>)}
          </div>
          <button onClick={() => setStep(2)} className="rw-cta nf-press w-full h-12 rounded-full" style={{ background: HOT, color: BG, fontFamily: MONO, fontWeight: 700, fontSize: 14, letterSpacing: '.1em' }}>NEXT</button>
        </>
      )}
      {step === 2 && (
        <>
          <p style={{ margin: '6px 0 12px', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 26, lineHeight: 1.05, color: INK }}>What got in the way?</p>
          <div className="flex flex-wrap gap-2 mb-4">
            {BLOCKERS.map((b) => <button key={b.key} onClick={() => toggle(blockers, setBlockers, b.key)} className="nf-press rounded-full px-3.5 py-2.5" style={chip(blockers.includes(b.key), EMERALD)}>{b.emoji} {b.label}</button>)}
          </div>
          <button disabled={saving} onClick={save} className="rw-cta nf-press w-full h-12 rounded-full" style={{ background: HOT, color: BG, fontFamily: MONO, fontWeight: 700, fontSize: 14, letterSpacing: '.1em', opacity: saving ? 0.6 : 1 }}>{saving ? 'SAVING…' : 'DONE'}</button>
          {err && <p className="mt-2 text-[13px]" style={{ color: '#FF8A7A' }}>{err}</p>}
        </>
      )}
    </div>
  )
}

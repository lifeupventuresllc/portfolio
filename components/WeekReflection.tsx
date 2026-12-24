'use client'

// "Your Week" page (lib/reflection.ts, mockup ~/Desktop/Reflection-Mockup.html).
// Calm and professional: no emojis except the daily faces (Asa 2026-12-24).
// "Download my week" draws the same page into a picture and saves/shares it.
import { useState } from 'react'
import Link from 'next/link'
import { FACES, type WeekSummary } from '@/lib/reflection'

const INK = '#EDE7DA', BG = '#021F16', HOT = '#FFB21E', EMERALD = '#1EE38A', MUTE = 'rgba(237,231,218,.72)', CARD = '#0A3124'
const SERIF = "Georgia, 'Times New Roman', serif"
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"

type Props = { firstName: string; range: string; summary: WeekSummary; chosen: string | null; lastFocus: string | null; isThisWeek: boolean }

function headline(name: string, s: WeekSummary, isThisWeek: boolean) {
  if (!s.showed) return { lead: `${name}, your week starts here.`, gold: '', sub: 'Tap how your day felt each evening. Your page fills in as you go.' }
  const sub = s.showed < s.passed ? (s.passed - s.showed === 1 ? 'The other day still counts. Rest is part of the plan.' : 'The other days still count. Rest is part of the plan.') : 'Every day so far. Be proud of that.'
  return { lead: `${name}, you showed up for yourself `, gold: `${s.showed} of ${isThisWeek ? s.passed : 7} days.`, sub }
}

export default function WeekReflection({ firstName, range, summary: s, chosen, lastFocus, isThisWeek }: Props) {
  const [pick, setPick] = useState<string | null>(chosen)
  const [saved, setSaved] = useState(false)
  const [dl, setDl] = useState<'idle' | 'busy' | 'done' | 'err'>('idle')
  const h = headline(firstName, s, isThisWeek)
  const g = s.growing
  const maxG = Math.max(1, ...g)

  async function choose(step: string) {
    setPick(step); setSaved(false)
    const r = await fetch('/api/plan/reflect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'focus', focus: step }) }).catch(() => null)
    if (r?.ok) setSaved(true)
  }

  async function download() {
    setDl('busy')
    try {
      const blob = await drawWeek({ range, s, h, step: pick })
      const file = new File([blob], `my-week-${s.weekOf}.png`, { type: 'image/png' })
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'My week' }).catch(() => {})
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      }
      setDl('done')
    } catch { setDl('err') }
  }

  const card = (title: string, body: React.ReactNode) => (
    <div className="rounded-[18px] p-4 mb-3" style={{ background: CARD }}>
      <p style={{ margin: '0 0 10px', fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: MUTE }}>{title}</p>
      {body}
    </div>
  )

  return (
    <div className="min-h-[100dvh] px-4 pb-28" style={{ background: BG, color: INK, paddingTop: 'calc(16px + env(safe-area-inset-top))' }}>
      <div className="max-w-md mx-auto">
        <Link href="/plan" className="nf-press inline-flex items-center gap-1.5 h-11 px-4 rounded-full mb-5" style={{ background: 'rgba(237,231,218,.1)', color: INK, fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: '.1em' }}>← HOME</Link>
        <p style={{ margin: 0, fontFamily: MONO, fontSize: 11, letterSpacing: '.14em', textTransform: 'uppercase', color: MUTE }}>Your week · {range}</p>
        <h1 style={{ margin: '8px 0 6px', fontFamily: SERIF, fontWeight: 500, fontSize: 28, lineHeight: 1.2 }}>{h.lead}<span style={{ color: HOT }}>{h.gold}</span></h1>
        <p className="text-[14px] mb-5" style={{ color: MUTE }}>{h.sub}</p>

        {lastFocus && card('Your step this week', <p style={{ margin: 0, fontSize: 17, lineHeight: 1.4 }}>{lastFocus}</p>)}

        {card('How your week felt', (
          <div className="flex justify-between">
            {s.days.map((d) => (
              <div key={d.day} className="text-center" style={{ fontSize: 11, color: MUTE }}>
                <div style={{ fontSize: 22, marginBottom: 4, opacity: d.future ? 0.25 : 1 }}>{d.mood ? FACES[d.mood - 1] : '·'}</div>{d.label}
              </div>
            ))}
          </div>
        ))}

        {s.carried && card('What carried you', <p style={{ margin: 0, fontSize: 17, lineHeight: 1.4 }}>{s.carried}</p>)}
        {s.heavy && card('What was heavy', <p style={{ margin: 0, fontSize: 17, lineHeight: 1.4 }}>{s.heavy}</p>)}

        {card("How you're growing", (
          <>
            <div className="flex items-end gap-3.5 mb-2" style={{ height: 70 }}>
              {g.map((n, i) => (
                <div key={i} className="rounded-t-lg" style={{ width: 40, height: Math.max(8, Math.round((n / maxG) * 66)), background: i === 2 ? EMERALD : '#1b5a43', boxShadow: i === 2 ? '0 0 14px rgba(30,227,138,.5)' : 'none' }} />
              ))}
            </div>
            <p className="text-[13px]" style={{ margin: 0, color: MUTE }}>Good days over the last three weeks: {g[0]}, then {g[1]}, now <b style={{ color: EMERALD }}>{g[2]}</b>.</p>
          </>
        ))}

        {card('One gentle step for next week', (
          <>
            <div className="flex flex-wrap gap-2">
              {s.steps.map((st) => (
                <button key={st} onClick={() => choose(st)} className="nf-press rounded-full px-3.5 py-2.5 text-[14px]" style={{ background: BG, border: `2px solid ${pick === st ? EMERALD : 'rgba(237,231,218,.15)'}`, color: pick === st ? EMERALD : INK }}>{st}</button>
              ))}
            </div>
            {saved && <p className="mt-2 text-[13px]" style={{ margin: '8px 0 0', color: EMERALD }}>Saved. I&apos;ll remind you of it next week.</p>}
          </>
        ))}

        <p className="text-center my-5" style={{ fontFamily: SERIF, fontStyle: 'italic', fontSize: 15, color: MUTE }}>Be patient with yourself. Small steps, every week.</p>
        <button onClick={download} disabled={dl === 'busy'} className="rw-cta nf-press w-full h-14 rounded-2xl" style={{ background: HOT, color: BG, fontWeight: 800, fontSize: 16, opacity: dl === 'busy' ? 0.6 : 1 }}>
          {dl === 'busy' ? 'Making your page…' : dl === 'done' ? 'Saved. Download again' : 'Download my week'}
        </button>
        {dl === 'err' && <p className="mt-2 text-center text-[13px]" style={{ color: '#FF8A7A' }}>That didn&apos;t work. Try again.</p>}
      </div>
    </div>
  )
}

// ---- the downloadable picture (1080 × 1600) ----
async function drawWeek({ range, s, h, step }: { range: string; s: WeekSummary; h: { lead: string; gold: string; sub: string }; step: string | null }): Promise<Blob> {
  const W = 1080, H = 1600, P = 80
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')!
  x.fillStyle = BG; x.fillRect(0, 0, W, H)
  const wrap = (text: string, font: string, color: string, top: number, lh: number, maxW = W - P * 2) => {
    x.font = font; x.fillStyle = color
    const words = text.split(' '); let line = '', y = top
    for (const w of words) {
      const t = line ? `${line} ${w}` : w
      if (x.measureText(t).width > maxW && line) { x.fillText(line, P, y); line = w; y += lh } else line = t
    }
    if (line) x.fillText(line, P, y)
    return y + lh
  }
  const box = (top: number, height: number, title: string) => {
    x.fillStyle = CARD; x.beginPath(); x.roundRect(P - 20, top, W - (P - 20) * 2, height, 32); x.fill()
    x.font = '600 26px Menlo, monospace'; x.fillStyle = MUTE; x.fillText(title.toUpperCase(), P + 10, top + 52)
  }
  x.font = '600 28px Menlo, monospace'; x.fillStyle = MUTE; x.fillText(`YOUR WEEK · ${range.toUpperCase()}`, P, 130)
  let y = wrap(`${h.lead}${h.gold}`, '500 60px Georgia, serif', INK, 220, 74)
  y = wrap(h.sub, '32px Georgia, serif', MUTE, y + 10, 44) + 20

  box(y, 210, 'How your week felt')
  s.days.forEach((d, i) => {
    const cx = P + 40 + i * ((W - P * 2 - 80) / 6)
    x.textAlign = 'center'; x.font = '64px serif'; x.globalAlpha = d.future ? 0.25 : 1
    x.fillText(d.mood ? FACES[d.mood - 1] : '·', cx, y + 145); x.globalAlpha = 1
    x.font = '26px Menlo, monospace'; x.fillStyle = MUTE; x.fillText(d.label, cx, y + 190); x.textAlign = 'left'
  })
  y += 240
  for (const [t, body] of [['What carried you', s.carried], ['What was heavy', s.heavy], ['One gentle step for next week', step]] as const) {
    if (!body) continue
    box(y, 190, t)
    wrap(body, '40px Georgia, serif', INK, y + 115, 50, W - P * 2 - 20)
    y += 220
  }
  x.font = 'italic 34px Georgia, serif'; x.fillStyle = MUTE; x.textAlign = 'center'
  x.fillText('Be patient with yourself. Small steps, every week.', W / 2, H - 140)
  x.font = '600 28px Menlo, monospace'; x.fillStyle = HOT; x.fillText('LYFE UP FITNESS', W / 2, H - 80)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'))
}

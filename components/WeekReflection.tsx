'use client'

// "Your Week" page (lib/reflection.ts). v2 2026-12-24 per Asa's approved
// mockup ~/Desktop/Your-Week-Mockup-v2.html: the app's own fonts, her real
// stats up top, write-your-own step, a glowing Download. No emojis except the
// daily faces. "Download my week" draws the page into a picture and saves/shares it.
import { useState } from 'react'
import Link from 'next/link'
import { FACES, type WeekSummary } from '@/lib/reflection'

const INK = '#EDE7DA', BG = '#021F16', HOT = '#FFB21E', EMERALD = '#1EE38A', MUTE = 'rgba(237,231,218,.68)', CARD = '#0A3124'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const BODY = "var(--font-inter), Inter, system-ui, sans-serif"

export type WeekStats = { workouts: number[]; showedLast: number; meals: number[]; streak: number }
type Props = { firstName: string; range: string; summary: WeekSummary; stats: WeekStats; chosen: string | null; lastFocus: string | null; isThisWeek: boolean }

function headline(name: string, s: WeekSummary, isThisWeek: boolean) {
  if (!s.showed) return { lead: `${name}, your week starts here.`, gold: '', sub: 'Tap how your day felt each evening. Your page fills in as you go.' }
  const sub = s.showed < s.passed ? (s.passed - s.showed === 1 ? 'The other day still counts. Rest is part of the plan.' : 'The other days still count. Rest is part of the plan.') : 'Every day so far. Be proud of that.'
  return { lead: `${name}, you showed up `, gold: `${s.showed} of ${isThisWeek ? s.passed : 7} days.`, sub }
}

const diff = (now: number, before: number, word: string) =>
  now > before ? `+${now - before} from last week` : now === before && now > 0 ? `Same as last week` : now < before ? `Last week: ${before}` : word

export default function WeekReflection({ firstName, range, summary: s, stats, chosen, lastFocus, isThisWeek }: Props) {
  const [pick, setPick] = useState<string | null>(chosen)
  const [own, setOwn] = useState('')
  const [extra, setExtra] = useState<string | null>(chosen && !s.steps.includes(chosen) ? chosen : null)
  const [saved, setSaved] = useState(false)
  const [dl, setDl] = useState<'idle' | 'busy' | 'done' | 'err'>('idle')
  const h = headline(firstName, s, isThisWeek)
  const w = stats.workouts
  const maxW = Math.max(1, ...w)
  const steps = extra ? [...s.steps, extra] : s.steps

  async function choose(step: string) {
    setPick(step); setSaved(false)
    const r = await fetch('/api/plan/reflect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'focus', focus: step }) }).catch(() => null)
    if (r?.ok) setSaved(true)
  }
  function saveOwn() {
    const v = own.trim().slice(0, 80)
    if (!v) return
    setExtra(v); setOwn(''); choose(v)
  }

  const tiles = [
    { n: w[2], l: 'Workouts done', d: diff(w[2], w[1], 'Your first one is waiting') },
    { n: s.showed, l: 'Days showed up', d: diff(s.showed, stats.showedLast, 'Start tonight') },
    { n: stats.meals[1], l: 'Meals logged', d: diff(stats.meals[1], stats.meals[0], 'Log one meal today') },
    { n: stats.streak, l: 'Day streak', d: stats.streak >= 2 ? 'Keep it going' : 'Every day counts' },
  ]

  async function download() {
    setDl('busy')
    try {
      const blob = await drawWeek({ range, s, h, step: pick, tiles })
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

  const label = (t: string) => <p style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: MUTE }}>{t}</p>
  const card = (title: string, body: React.ReactNode) => (
    <div className="rounded-[20px] p-4 mb-3" style={{ background: CARD }}>{label(title)}{body}</div>
  )

  return (
    <div className="min-h-[100dvh] px-4 pb-28" style={{ background: BG, color: INK, fontFamily: BODY, paddingTop: 'calc(16px + env(safe-area-inset-top))' }}>
      <style>{`
        .yw-dl{animation:ywGlow 2.4s ease-in-out infinite;transition:transform .15s ease,box-shadow .15s ease}
        .yw-dl:hover{transform:translateY(-2px) scale(1.02);box-shadow:0 0 0 6px rgba(255,178,30,.18),0 0 40px rgba(255,178,30,.75)}
        .yw-dl:active{transform:scale(.97)}
        @keyframes ywGlow{0%,100%{box-shadow:0 0 0 0 rgba(255,178,30,.5),0 0 22px rgba(255,178,30,.35)}50%{box-shadow:0 0 0 8px rgba(255,178,30,0),0 0 38px rgba(255,178,30,.7)}}
        @media (prefers-reduced-motion: reduce){.yw-dl{animation:none}}
      `}</style>
      <div className="max-w-md mx-auto">
        <Link href="/plan" className="nf-press inline-flex items-center gap-1.5 h-11 px-4 rounded-full mb-5" style={{ background: 'rgba(237,231,218,.1)', color: INK, fontSize: 12, fontWeight: 700, letterSpacing: '.1em' }}>← HOME</Link>
        <p style={{ margin: 0, fontSize: 12, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase', color: MUTE }}>Your week · {range}</p>
        <h1 style={{ margin: '8px 0 8px', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 46, lineHeight: 0.92, textTransform: 'uppercase' }}>{h.lead}<span style={{ color: HOT }}>{h.gold}</span></h1>
        <p className="text-[15px] mb-5" style={{ color: MUTE, lineHeight: 1.45 }}>{h.sub}</p>

        <div className="grid grid-cols-2 gap-2.5 mb-3">
          {tiles.map((t) => (
            <div key={t.l} className="rounded-[20px] p-3.5" style={{ background: CARD }}>
              <div style={{ fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 44, lineHeight: 1 }}>{t.n}</div>
              <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: MUTE, marginTop: 4 }}>{t.l}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: EMERALD, marginTop: 6 }}>{t.d}</div>
            </div>
          ))}
        </div>

        {lastFocus && card('Your step this week', <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>{lastFocus}</p>)}

        {card('How your week felt', (
          <div className="flex justify-between">
            {s.days.map((d) => (
              <div key={d.day} className="text-center" style={{ fontSize: 11, fontWeight: 600, color: MUTE }}>
                <div style={{ fontSize: 23, marginBottom: 6, opacity: d.future ? 0.25 : 1 }}>{d.mood ? FACES[d.mood - 1] : '·'}</div>{d.label}
              </div>
            ))}
          </div>
        ))}

        {s.carried && card('What carried you', <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>{s.carried}</p>)}
        {s.heavy && card('What was heavy', <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>{s.heavy}</p>)}

        {card("How you're growing", (
          <>
            <div className="flex items-end gap-3" style={{ height: 80 }}>
              {w.map((n, i) => (
                <div key={i} className="flex-1 rounded-t-[10px]" style={{ height: `${Math.max(8, Math.round((n / maxW) * 95))}%`, background: i === 2 ? EMERALD : '#1b5a43', boxShadow: i === 2 ? '0 0 16px rgba(30,227,138,.5)' : 'none' }} />
              ))}
            </div>
            <div className="flex gap-3 mt-1.5">
              {['2 wks ago', 'Last week', 'This week'].map((t) => <span key={t} className="flex-1 text-center" style={{ fontSize: 11, color: MUTE }}>{t}</span>)}
            </div>
            <p className="text-[13px]" style={{ margin: '10px 0 0', color: MUTE }}>
              Workouts: {w[0]}, then {w[1]}, now <b style={{ color: EMERALD }}>{w[2]}</b>.{w[2] > w[1] ? " You're getting stronger." : w[2] > 0 ? ' Keep showing up.' : ''}
            </p>
          </>
        ))}

        {card('One gentle step for next week', (
          <>
            <div className="flex flex-wrap gap-2">
              {steps.map((st) => (
                <button key={st} onClick={() => choose(st)} className="nf-press rounded-full px-3.5 py-2.5 text-[14px]" style={{ background: BG, border: `2px solid ${pick === st ? EMERALD : 'rgba(237,231,218,.15)'}`, color: pick === st ? EMERALD : INK }}>{st}</button>
              ))}
            </div>
            <form className="flex gap-2 mt-2.5" onSubmit={(e) => { e.preventDefault(); saveOwn() }}>
              <input value={own} onChange={(e) => setOwn(e.target.value)} maxLength={80} placeholder="Or write your own…" aria-label="Write your own step"
                className="flex-1 min-w-0 rounded-[14px] px-3 py-3 text-[16px] outline-none" style={{ background: BG, border: '2px solid rgba(237,231,218,.15)', color: INK }} />
              <button type="submit" className="nf-press rounded-[14px] px-4 font-bold text-[14px]" style={{ background: EMERALD, color: BG, opacity: own.trim() ? 1 : 0.5 }}>Save</button>
            </form>
            {saved && <p className="text-[13px]" style={{ margin: '8px 0 0', color: EMERALD }}>Saved. I&apos;ll remind you of it next week.</p>}
          </>
        ))}

        <p className="text-center my-5" style={{ fontStyle: 'italic', fontSize: 15, color: MUTE }}>Be patient with yourself. Small steps, every week.</p>
        <button onClick={download} disabled={dl === 'busy'} className="yw-dl w-full h-[58px] rounded-[18px]" style={{ background: HOT, color: BG, fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 24, textTransform: 'uppercase', opacity: dl === 'busy' ? 0.6 : 1 }}>
          {dl === 'busy' ? 'Making your page…' : dl === 'done' ? 'Saved. Download again' : 'Download my week'}
        </button>
        {dl === 'err' && <p className="mt-2 text-center text-[13px]" style={{ color: '#FF8A7A' }}>That didn&apos;t work. Try again.</p>}
      </div>
    </div>
  )
}

// ---- the downloadable picture (1080 × 1920, phone-story size) ----
async function drawWeek({ range, s, h, step, tiles }: { range: string; s: WeekSummary; h: { lead: string; gold: string; sub: string }; step: string | null; tiles: { n: number; l: string; d: string }[] }): Promise<Blob> {
  await document.fonts?.ready
  const W = 1080, H = 1920, P = 80
  const head = getComputedStyle(document.body).getPropertyValue('--font-barlow').trim() || "'Barlow Condensed'"
  const body = getComputedStyle(document.body).getPropertyValue('--font-inter').trim() || 'Inter'
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')!
  x.fillStyle = BG; x.fillRect(0, 0, W, H)
  const wrap = (text: string, font: string, color: string, top: number, lh: number, maxW = W - P * 2, left = P) => {
    x.font = font; x.fillStyle = color
    let line = '', y = top
    for (const word of text.split(' ')) {
      const t = line ? `${line} ${word}` : word
      if (x.measureText(t).width > maxW && line) { x.fillText(line, left, y); line = word; y += lh } else line = t
    }
    if (line) x.fillText(line, left, y)
    return y + lh
  }
  const box = (left: number, top: number, w: number, height: number) => { x.fillStyle = CARD; x.beginPath(); x.roundRect(left, top, w, height, 32); x.fill() }
  const label = (t: string, left: number, top: number) => { x.font = `700 26px ${body}`; x.fillStyle = MUTE; x.fillText(t.toUpperCase(), left, top) }

  label(`Your week · ${range}`, P, 130)
  let y = wrap(`${h.lead}${h.gold}`.toUpperCase(), `italic 800 92px ${head}`, INK, 240, 88)
  y = wrap(h.sub, `34px ${body}`, MUTE, y + 6, 46) + 20

  const tw = (W - P * 2 - 24) / 2
  tiles.forEach((t, i) => {
    const left = P + (i % 2) * (tw + 24), top = y + Math.floor(i / 2) * 224
    box(left, top, tw, 200)
    x.font = `italic 800 96px ${head}`; x.fillStyle = INK; x.fillText(String(t.n), left + 32, top + 100)
    label(t.l, left + 32, top + 142)
    x.font = `600 26px ${body}`; x.fillStyle = EMERALD; x.fillText(t.d, left + 32, top + 180)
  })
  y += 2 * 224 + 10

  box(P, y, W - P * 2, 210); label('How your week felt', P + 32, y + 56)
  s.days.forEach((d, i) => {
    const cx = P + 70 + i * ((W - P * 2 - 140) / 6)
    x.textAlign = 'center'; x.font = '62px serif'; x.globalAlpha = d.future ? 0.25 : 1
    x.fillText(d.mood ? FACES[d.mood - 1] : '·', cx, y + 140); x.globalAlpha = 1
    x.font = `600 24px ${body}`; x.fillStyle = MUTE; x.fillText(d.label, cx, y + 188); x.textAlign = 'left'
  })
  y += 234
  for (const [t, text] of [['What carried you', s.carried], ['What was heavy', s.heavy], ['One gentle step for next week', step]] as const) {
    if (!text || y > H - 360) continue
    box(P, y, W - P * 2, 180); label(t, P + 32, y + 56)
    wrap(text, `38px ${body}`, INK, y + 112, 48, W - P * 2 - 64, P + 32)
    y += 204
  }
  x.textAlign = 'center'
  x.font = `italic 34px ${body}`; x.fillStyle = MUTE; x.fillText('Be patient with yourself. Small steps, every week.', W / 2, H - 140)
  x.font = `italic 800 40px ${head}`; x.fillStyle = HOT; x.fillText('LYFE UP FITNESS', W / 2, H - 80)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'))
}

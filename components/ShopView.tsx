'use client'

import { useEffect, useState } from 'react'
import { hapticTap } from '@/lib/haptics'

// Shop tab — clean and quiet on purpose: one title, one row of filters, a
// grid of items. "Notify me" saves her interest through the existing
// feedback route (challenge_progress '__feedback__', context 'shop:<id>'),
// so Asa can see which products women want before stocking them.

const INK = '#EDE7DA', MUTE = 'rgba(237,231,218,.62)', LINE = 'rgba(237,231,218,.12)', GOLD = '#E5A93C', APP = '#021F16'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"

type Cat = 'Supplements' | 'Apparel' | 'Gear'
type Item = { id: string; cat: Cat; name: string; line: string; icon: 'tub' | 'bottle' | 'leggings' | 'bra' | 'hoodie' | 'kettlebell' | 'dumbbell' | 'band' | 'mat' }

const ITEMS: Item[] = [
  { id: 'protein', cat: 'Supplements', name: 'Whey Protein', line: 'Vanilla · helps you hit your protein', icon: 'tub' },
  { id: 'multi', cat: 'Supplements', name: "Women's Multivitamin", line: 'One a day', icon: 'bottle' },
  { id: 'electrolytes', cat: 'Supplements', name: 'Electrolytes', line: 'For workout days', icon: 'bottle' },
  { id: 'leggings', cat: 'Apparel', name: 'High-Waist Leggings', line: 'Squat-proof, soft hold', icon: 'leggings' },
  { id: 'bra', cat: 'Apparel', name: 'Sports Bra', line: 'Medium support', icon: 'bra' },
  { id: 'hoodie', cat: 'Apparel', name: 'Lyfe Up Hoodie', line: 'Oversized fit', icon: 'hoodie' },
  { id: 'kettlebell', cat: 'Gear', name: 'Kettlebell', line: 'For your kettlebell days', icon: 'kettlebell' },
  { id: 'dumbbells', cat: 'Gear', name: 'Dumbbell Pair', line: 'For your dumbbell days', icon: 'dumbbell' },
  { id: 'bands', cat: 'Gear', name: 'Resistance Bands', line: 'Set of 3', icon: 'band' },
  { id: 'mat', cat: 'Gear', name: 'Workout Mat', line: 'Thick and non-slip', icon: 'mat' },
]

function Icon({ kind }: { kind: Item['icon'] }) {
  const s = { fill: 'none', stroke: INK, strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const p: Record<Item['icon'], JSX.Element> = {
    tub: <><rect x="16" y="20" width="32" height="34" rx="5" {...s} /><rect x="14" y="12" width="36" height="9" rx="3" {...s} /><path d="M16 32h32" {...s} /></>,
    bottle: <><rect x="20" y="20" width="24" height="34" rx="6" {...s} /><rect x="24" y="11" width="16" height="9" rx="2" {...s} /><path d="M20 34h24" {...s} /></>,
    leggings: <path d="M22 10h20l2 44h-9l-3-30-3 30h-9z" {...s} />,
    bra: <><path d="M14 22c6 0 10 8 18 8s12-8 18-8" {...s} /><path d="M14 22v16c6 4 30 4 36 0V22" {...s} /><path d="M20 22l4-10M44 22l-4-10" {...s} /></>,
    hoodie: <><path d="M22 14c3 6 17 6 20 0l10 8-4 8-4-2v26H20V28l-4 2-4-8z" {...s} /><path d="M28 18v8M36 18v8" {...s} /></>,
    kettlebell: <><path d="M23 26c0-14 18-14 18 0" {...s} /><circle cx="32" cy="39" r="14" {...s} /></>,
    dumbbell: <><rect x="8" y="24" width="8" height="16" rx="2" {...s} /><rect x="48" y="24" width="8" height="16" rx="2" {...s} /><path d="M16 32h32" {...s} /></>,
    band: <><ellipse cx="32" cy="32" rx="20" ry="12" {...s} /><ellipse cx="32" cy="32" rx="12" ry="6" {...s} /></>,
    mat: <><rect x="10" y="26" width="34" height="14" rx="3" {...s} /><circle cx="48" cy="33" r="7" {...s} /></>,
  }
  return <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden>{p[kind]}</svg>
}

const SAVED_KEY = 'shop_notify_v1'

export default function ShopView() {
  const [cat, setCat] = useState<'All' | Cat>('All')
  const [saved, setSaved] = useState<Record<string, true>>({})
  useEffect(() => { try { setSaved(JSON.parse(localStorage.getItem(SAVED_KEY) || '{}')) } catch { /* ignore */ } }, [])

  async function notify(it: Item) {
    hapticTap()
    const next = { ...saved, [it.id]: true as const }
    setSaved(next)
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)) } catch { /* ignore */ }
    fetch('/api/plan/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'up', category: 'general', context: `shop:${it.id}`, text: `Notify me: ${it.name}`, page: '/plan/shop' }),
    }).catch(() => {})
  }

  const list = cat === 'All' ? ITEMS : ITEMS.filter((i) => i.cat === cat)
  return (
    <div className="max-w-2xl mx-auto px-5 pt-8 pb-32" style={{ background: APP, color: INK, minHeight: '100vh' }}>
      <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: '.2em', color: GOLD }}>LYFE UP</span>
      <h1 style={{ margin: '6px 0 0', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 48, lineHeight: 0.9, textTransform: 'uppercase' }}>Shop</h1>
      <p style={{ margin: '10px 0 0', fontSize: 15, color: MUTE }}>Made for your plan. Coming soon.</p>

      <div className="flex gap-2 mt-6 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        {(['All', 'Supplements', 'Apparel', 'Gear'] as const).map((c) => {
          const on = c === cat
          return (
            <button key={c} onClick={() => { hapticTap(); setCat(c) }} aria-pressed={on} className="nf-press shrink-0 rounded-full px-4"
              style={{ height: 38, fontSize: 14, fontWeight: 600, border: `1px solid ${on ? INK : LINE}`, background: on ? INK : 'transparent', color: on ? APP : INK }}>
              {c}
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-6 mt-6">
        {list.map((it) => {
          const done = !!saved[it.id]
          return (
            <div key={it.id} className="flex flex-col">
              <div className="flex items-center justify-center rounded-2xl" style={{ aspectRatio: '1 / 1', background: 'rgba(237,231,218,.04)', border: `1px solid ${LINE}` }}>
                <Icon kind={it.icon} />
              </div>
              <span style={{ marginTop: 10, fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: '.14em', color: MUTE, textTransform: 'uppercase' }}>{it.cat}</span>
              <span style={{ marginTop: 3, fontSize: 15, fontWeight: 600 }}>{it.name}</span>
              <span style={{ marginTop: 2, fontSize: 13, color: MUTE }}>{it.line}</span>
              <button onClick={() => !done && notify(it)} disabled={done} className="nf-press mt-3 rounded-full"
                style={{ height: 40, fontSize: 13, fontWeight: 600, border: `1px solid ${done ? 'transparent' : LINE}`, background: done ? 'rgba(30,227,138,.12)' : 'transparent', color: done ? '#1EE38A' : INK }}>
                {done ? "You're on the list ✓" : 'Notify me'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

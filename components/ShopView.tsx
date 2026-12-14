'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { hapticTap } from '@/lib/haptics'

// Shop tab, v2 (2026-12-13, Asa: "simplistic… look just like" clean
// fashion-brand stores — light page, full-bleed photo, small uppercase
// type, tall product photos — "use African American women"). Photos are the
// app's own brand shots. Nothing is sold yet: every item is "Coming soon"
// with Notify me, saved through the feedback route (context 'shop:<id>') so
// Asa sees which products women want before stocking them.

const PAPER = '#F3EFE9', INKD = '#141414', SOFTD = 'rgba(20,20,20,.55)', LINED = 'rgba(20,20,20,.12)', TILE = '#E6E0D7'
const SANS = "var(--font-inter), Inter, 'Helvetica Neue', Arial, sans-serif"

type Cat = 'Apparel' | 'Gear' | 'Supplements'
type Item = { id: string; cat: Cat; name: string; detail: string; photo?: string; pos?: string; mark?: 'tub' | 'bottle' | 'band' }

const ITEMS: Item[] = [
  { id: 'leggings', cat: 'Apparel', name: 'Sculpt Legging', detail: 'High waist · squat-proof', photo: '/images/brand/sculpt-session-hero.jpg', pos: '50% 60%' },
  { id: 'bra', cat: 'Apparel', name: 'Studio Bra', detail: 'Medium support', photo: '/images/brand/studio-stretch.jpg', pos: '55% 40%' },
  { id: 'set', cat: 'Apparel', name: 'Two-Piece Set', detail: 'Bra and short', photo: '/images/brand/side-plank-smile.jpg', pos: '50% 40%' },
  { id: 'kettlebell', cat: 'Gear', name: 'Kettlebell', detail: 'For your kettlebell days', photo: '/images/brand/kettlebell-squat.jpg', pos: '50% 50%' },
  { id: 'dumbbells', cat: 'Gear', name: 'Dumbbell Pair', detail: 'For your dumbbell days', photo: '/images/brand/bicep-curl-focus.jpg', pos: '50% 35%' },
  { id: 'mat', cat: 'Gear', name: 'Studio Mat', detail: 'Thick, non-slip', photo: '/images/brand/mindful-moment.jpg', pos: '50% 50%' },
  { id: 'bands', cat: 'Gear', name: 'Resistance Bands', detail: 'Set of 3', mark: 'band' },
  { id: 'protein', cat: 'Supplements', name: 'Whey Protein', detail: 'Vanilla', mark: 'tub' },
  { id: 'multi', cat: 'Supplements', name: "Women's Multi", detail: 'One a day', mark: 'bottle' },
  { id: 'electrolytes', cat: 'Supplements', name: 'Electrolytes', detail: 'For workout days', mark: 'bottle' },
]

function Mark({ kind, label }: { kind: NonNullable<Item['mark']>; label: string }) {
  const s = { fill: 'none', stroke: INKD, strokeWidth: 1.1 }
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ gap: 14 }}>
      <svg width="78" height="100" viewBox="0 0 78 100" aria-hidden>
        {kind === 'tub' && <><rect x="14" y="28" width="50" height="62" rx="6" {...s} /><rect x="11" y="16" width="56" height="13" rx="3" {...s} /></>}
        {kind === 'bottle' && <><rect x="20" y="30" width="38" height="62" rx="9" {...s} /><rect x="27" y="14" width="24" height="16" rx="3" {...s} /></>}
        {kind === 'band' && <><ellipse cx="39" cy="54" rx="30" ry="18" {...s} /><ellipse cx="39" cy="54" rx="19" ry="10" {...s} /></>}
      </svg>
      <span style={{ fontSize: 10, letterSpacing: '.22em', textTransform: 'uppercase', color: SOFTD }}>{label}</span>
    </div>
  )
}

const SAVED_KEY = 'shop_notify_v1'

export default function ShopView() {
  const [cat, setCat] = useState<'All' | Cat>('All')
  const [saved, setSaved] = useState<Record<string, true>>({})
  useEffect(() => { try { setSaved(JSON.parse(localStorage.getItem(SAVED_KEY) || '{}')) } catch { /* ignore */ } }, [])

  function notify(it: Item) {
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
  const tiny = { fontSize: 11, letterSpacing: '.18em', textTransform: 'uppercase' as const }

  return (
    <div style={{ background: PAPER, color: INKD, minHeight: '100dvh', fontFamily: SANS }} className="pb-32">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-center" style={{ height: 56, borderBottom: `1px solid ${LINED}` }}>
          <span style={{ ...tiny, fontSize: 13, letterSpacing: '.38em', fontWeight: 500 }}>Lyfe Up</span>
        </div>

        {/* Hero: one full-bleed photo, one quiet line. */}
        <div className="relative w-full" style={{ aspectRatio: '4 / 5' }}>
          <Image src="/images/brand/woman-a.jpg" alt="Woman in a brown two-piece workout set" fill priority sizes="(max-width: 672px) 100vw, 672px" style={{ objectFit: 'cover', objectPosition: '50% 30%' }} />
          <div className="absolute inset-x-0 bottom-0 px-6 pb-7 pt-24" style={{ background: 'linear-gradient(180deg,transparent,rgba(0,0,0,.45))', color: '#fff' }}>
            <span style={{ ...tiny, display: 'block', opacity: 0.9 }}>Coming soon</span>
            <span style={{ display: 'block', marginTop: 8, fontSize: 26, fontWeight: 500, letterSpacing: '.02em' }}>The Essentials</span>
          </div>
        </div>

        {/* Text-only filters, underline on the open one. */}
        <nav className="flex justify-center" style={{ gap: 26, padding: '22px 0 6px' }}>
          {(['All', 'Apparel', 'Gear', 'Supplements'] as const).map((c) => {
            const on = c === cat
            return (
              <button key={c} onClick={() => { hapticTap(); setCat(c) }} aria-pressed={on}
                style={{ ...tiny, background: 'none', border: 0, padding: '6px 0', color: on ? INKD : SOFTD, fontWeight: on ? 600 : 400, borderBottom: `1px solid ${on ? INKD : 'transparent'}` }}>
                {c}
              </button>
            )
          })}
        </nav>

        <div className="grid grid-cols-2" style={{ gap: '28px 2px', marginTop: 18 }}>
          {list.map((it) => {
            const done = !!saved[it.id]
            return (
              <div key={it.id} className="flex flex-col">
                <div className="relative w-full overflow-hidden" style={{ aspectRatio: '3 / 4', background: TILE }}>
                  {it.photo
                    ? <Image src={it.photo} alt={it.name} fill sizes="(max-width: 672px) 50vw, 336px" style={{ objectFit: 'cover', objectPosition: it.pos || '50% 50%' }} />
                    : <Mark kind={it.mark!} label={it.name} />}
                </div>
                <div className="px-4" style={{ paddingTop: 12 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 500, letterSpacing: '.04em' }}>{it.name}</span>
                  <span style={{ display: 'block', fontSize: 12, color: SOFTD, marginTop: 3 }}>{it.detail}</span>
                  <div className="flex items-center justify-between" style={{ marginTop: 10 }}>
                    <span style={{ ...tiny, fontSize: 10, color: SOFTD }}>Coming soon</span>
                    <button onClick={() => !done && notify(it)} disabled={done}
                      style={{ ...tiny, fontSize: 10, background: 'none', border: 0, padding: '6px 0', color: INKD, fontWeight: 600, borderBottom: done ? '1px solid transparent' : `1px solid ${INKD}` }}>
                      {done ? 'On the list ✓' : 'Notify me'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <p className="text-center px-8" style={{ ...tiny, fontSize: 10, color: SOFTD, marginTop: 44, lineHeight: 1.9 }}>Made for women who put everyone else first.</p>
      </div>
    </div>
  )
}

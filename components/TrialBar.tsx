'use client'

import { useSubscribe } from './SubscribeButton'

// Days 1–3: slim gold bar at the top — a ring that fills as the free days get
// used, the days left, and a Subscribe button. No emojis (Asa: classy).
const GOLD = '#E5A93C'
const BG = '#021F16'
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"

export default function TrialBar({ endsAt, totalDays }: { endsAt: string; totalDays: number }) {
  const { go, busy } = useSubscribe()
  const msLeft = Math.max(0, new Date(endsAt).getTime() - Date.now())
  const daysLeft = Math.ceil(msLeft / 864e5)
  const used = 1 - msLeft / (totalDays * 864e5)
  const C = 2 * Math.PI * 18
  const label = msLeft < 864e5 ? 'LAST DAY' : `${daysLeft} DAYS LEFT`

  return (
    <div style={{ padding: 'calc(env(safe-area-inset-top) + 10px) 16px 0', background: BG }}>
      <style>{`
        @keyframes tb-in { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: none } }
        @keyframes tb-ring { from { stroke-dashoffset: ${C} } }
        @keyframes tb-glow { 0%,100% { box-shadow: 0 0 0 rgba(229,169,60,0) } 50% { box-shadow: 0 0 22px rgba(229,169,60,.35) } }
        @keyframes tb-pop { from { opacity: 0; transform: scale(.7) } to { opacity: 1; transform: none } }
      `}</style>
      <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, border: '1px solid rgba(229,169,60,.45)', borderRadius: 999, padding: '6px 6px 6px 12px', animation: 'tb-in .6s ease both, tb-glow 3.2s ease-in-out 1.2s infinite' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: MONO, fontSize: 11, letterSpacing: '.14em', color: '#EDE7DA' }}>
          <svg width="22" height="22" viewBox="0 0 40 40" style={{ transform: 'rotate(-90deg)', flexShrink: 0 }} aria-hidden>
            <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(229,169,60,.2)" strokeWidth="3" />
            <circle cx="20" cy="20" r="18" fill="none" stroke={GOLD} strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, Math.max(0.04, used)))} style={{ animation: 'tb-ring 1.4s cubic-bezier(.2,.8,.2,1) .3s both' }} />
          </svg>
          <span>FREE TRIAL · <b style={{ color: GOLD, display: 'inline-block', animation: 'tb-pop .5s ease .9s both' }}>{label}</b></span>
        </div>
        <button onClick={go} disabled={busy} style={{ background: GOLD, color: BG, border: 0, borderRadius: 999, padding: '8px 14px', fontFamily: MONO, fontWeight: 700, fontSize: 11, letterSpacing: '.12em', whiteSpace: 'nowrap', opacity: busy ? 0.6 : 1 }}>
          {busy ? '…' : 'SUBSCRIBE'}
        </button>
      </div>
    </div>
  )
}

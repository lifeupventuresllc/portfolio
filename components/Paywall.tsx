'use client'

import { useSubscribe } from './SubscribeButton'

// Day 4+: shown instead of the app until she subscribes ($10.99/month).
const GOLD = '#E5A93C'
const BG = '#021F16'
const INK = '#EDE7DA'
const DIM = 'rgba(237,231,218,.6)'
const LINE = 'rgba(237,231,218,.12)'
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"
const SERIF = "Georgia, 'Times New Roman', serif"

export default function Paywall() {
  const { go, busy, error } = useSubscribe()
  const perks = ['Your workout, picked every day', 'Meals that fit your calories and budget', 'Your plan, streak and progress — kept']
  const fade = (d: number) => ({ animation: `pw-up .7s ease ${d}s both` })

  return (
    <div style={{ minHeight: '100dvh', background: `radial-gradient(120% 70% at 50% 0%, #0b3a2a, ${BG} 65%)`, color: INK, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 'calc(env(safe-area-inset-top) + 48px) 24px calc(env(safe-area-inset-bottom) + 28px)', textAlign: 'center' }}>
      <style>{`
        @keyframes pw-up { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
        @keyframes pw-shine { 0% { transform: translateX(-120%) } 60%,100% { transform: translateX(260%) } }
      `}</style>
      <div style={{ width: '100%', maxWidth: 380, flex: 1, display: 'flex', flexDirection: 'column' }}>
        <p style={{ ...fade(0), fontFamily: MONO, fontSize: 12, letterSpacing: '.42em', color: GOLD, fontWeight: 700, margin: 0 }}>LYFE UP FITNESS</p>
        <div style={{ ...fade(0.15), width: 40, height: 1, background: GOLD, opacity: 0.7, margin: '14px auto 0' }} />
        <h1 style={{ ...fade(0.3), fontFamily: SERIF, fontWeight: 400, fontSize: 32, lineHeight: 1.2, margin: '28px 0 10px' }}>Your 3 free days<br />are done</h1>
        <p style={{ ...fade(0.4), color: DIM, fontSize: 15, margin: 0 }}>Keep your plan, your streak and your meals.</p>
        <div style={{ ...fade(0.55), fontSize: 52, fontWeight: 900, margin: '26px 0 2px' }}>
          $10.99<span style={{ fontSize: 17, color: DIM, fontWeight: 600 }}> / month</span>
        </div>
        <p style={{ ...fade(0.6), color: DIM, fontSize: 14, margin: 0 }}>Cancel anytime</p>
        <div style={{ textAlign: 'left', margin: '22px 4px 0' }}>
          {perks.map((t, i) => (
            <div key={t} style={{ ...fade(0.75 + i * 0.15), display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: `1px solid ${LINE}`, fontSize: 15 }}>
              <span style={{ width: 6, height: 6, borderRadius: 3, background: GOLD, flexShrink: 0 }} />{t}
            </div>
          ))}
        </div>
        <div style={{ flex: 1, minHeight: 28 }} />
        <button onClick={go} disabled={busy} style={{ ...fade(1.25), position: 'relative', overflow: 'hidden', width: '100%', background: GOLD, color: BG, border: 0, borderRadius: 14, padding: 18, fontFamily: MONO, fontWeight: 700, fontSize: 13, letterSpacing: '.18em', opacity: busy ? 0.7 : 1 }}>
          {busy ? 'OPENING CHECKOUT…' : 'CONTINUE · $10.99 / MONTH'}
          <span aria-hidden style={{ position: 'absolute', inset: 0, width: '40%', background: 'linear-gradient(100deg, transparent, rgba(255,255,255,.55), transparent)', animation: 'pw-shine 2.8s ease-in-out 2s infinite' }} />
        </button>
        {error && <p style={{ color: '#FF5A4E', fontSize: 13, margin: '10px 0 0' }}>Couldn&apos;t open checkout — please try again.</p>}
        <p style={{ ...fade(1.35), color: DIM, fontSize: 12, margin: '12px 0 0' }}>Secure checkout by Stripe</p>
      </div>
    </div>
  )
}

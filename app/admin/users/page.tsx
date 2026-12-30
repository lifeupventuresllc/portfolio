import Link from 'next/link'
import { requireAdmin } from '@/lib/admin'
import { sourceName } from '@/lib/traffic-source'
import { daysAgo, loadActivity, ownAccounts } from '@/lib/real-users'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

// Daily active users — Asa's measuring stick (2026-12-04). A person counts
// once per day, only after a real tap in the app (see migration 053). Coach
// accounts (admin/support) and Asa's own/test accounts are left out (lib/real-users.ts).

const BG = '#021F16'
const CARD = 'rgba(237,231,218,.05)'
const LINE = 'rgba(237,231,218,.12)'
const INK = '#EDE7DA'
const DIM = 'rgba(237,231,218,.55)'
const GOLD = '#E5A93C'
const GREEN = '#4CAF7D'
const RED = '#FF5A4E'
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"

export default async function DailyUsersPage() {
  const { svc } = await requireAdmin('/admin/users')

  const own = await ownAccounts(svc)
  const [{ used: rows, real }, { data: newAccounts }] = await Promise.all([
    loadActivity(svc, own),
    svc.from('profiles').select('id').not('email', 'is', null).gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()),
  ])
  const signups = (newAccounts || []).filter((a) => !own.has(a.id as string)).length
  const leftOut = Array.from(own.values()).sort()

  const today = daysAgo(0)
  const yesterday = daysAgo(1)
  const weekStart = daysAgo(6)

  const realDay = (d: string) => real.filter((r) => r.day === d).length
  const realWeek = new Set(real.filter((r) => r.day >= weekStart).map((r) => r.user_id)).size

  const todayRows = rows.filter((r) => r.day === today)
  const todayCount = todayRows.length
  const todaySigned = todayRows.filter((r) => !r.is_guest).length
  const yCount = rows.filter((r) => r.day === yesterday).length
  const diff = todayCount - yCount

  const weekRows = rows.filter((r) => r.day >= weekStart)
  const weekUsers = new Set(weekRows.map((r) => r.user_id)).size

  // 30 bars, oldest → today
  const series = Array.from({ length: 30 }, (_, i) => {
    const d = daysAgo(29 - i)
    return { d, n: rows.filter((r) => r.day === d).length }
  })
  const max = Math.max(1, ...series.map((s) => s.n))

  // Where this week's people came from (each person once)
  const firstSrc = new Map<string, string | null>()
  for (const r of weekRows) if (!firstSrc.has(r.user_id)) firstSrc.set(r.user_id, r.src)
  const bySrc = new Map<string, number>()
  firstSrc.forEach((s) => { const k = sourceName(s); bySrc.set(k, (bySrc.get(k) || 0) + 1) })
  const sources = Array.from(bySrc.entries()).sort((a, b) => b[1] - a[1])
  const srcMax = Math.max(1, ...sources.map((s) => s[1]))

  const label = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  return (
    <div style={{ minHeight: '100dvh', background: `radial-gradient(120% 60% at 50% 0%, #0b3a2a 0%, ${BG} 60%)`, color: INK, padding: '48px 16px 64px' }}>
      <style>{`
        @keyframes du-rise { from { transform: scaleY(0) } to { transform: scaleY(1) } }
        @keyframes du-fade { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
        @keyframes du-grow { from { width: 0 } }
        .du-bar { transform-origin: bottom; animation: du-rise .7s cubic-bezier(.2,.8,.2,1) both }
        .du-in { animation: du-fade .5s ease both }
      `}</style>
      <div style={{ maxWidth: 460, margin: '0 auto' }}>
        <Link href="/admin" style={{ color: DIM, fontSize: 12 }}>← Admin</Link>
        <p style={{ fontFamily: MONO, color: GOLD, fontSize: 11, letterSpacing: '.22em', fontWeight: 700, margin: '14px 0 4px' }}>DAILY USERS</p>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 22px' }}>How many people used the app</h1>

        {/* Today — the one number */}
        <div className="du-in" style={{ position: 'relative', overflow: 'hidden', borderRadius: 28, padding: '28px 20px 24px', textAlign: 'center', background: 'linear-gradient(160deg, rgba(229,169,60,.18), rgba(229,169,60,.03) 55%)', border: `2px solid ${GOLD}`, boxShadow: '0 0 60px rgba(229,169,60,.18)' }}>
          <p style={{ fontFamily: MONO, fontSize: 12, letterSpacing: '.2em', color: GOLD, margin: 0 }}>TODAY</p>
          <div style={{ fontSize: 96, fontWeight: 900, lineHeight: 1, margin: '10px 0 8px', textShadow: '0 0 30px rgba(229,169,60,.35)' }}>{todayCount}</div>
          <p style={{ margin: 0, color: DIM, fontSize: 15 }}>{todayCount === 1 ? 'real person' : 'real people'} used the app</p>
          <p style={{ margin: '10px 0 0', fontSize: 16, fontWeight: 700, color: GREEN }}>{realDay(today)} did something real</p>
          <p style={{ margin: '6px 0 0', color: DIM, fontSize: 13 }}>{todaySigned} signed up · {todayCount - todaySigned} guests</p>
          <span style={{ display: 'inline-block', marginTop: 14, padding: '6px 14px', borderRadius: 999, fontWeight: 700, fontSize: 13, background: diff > 0 ? 'rgba(76,175,125,.18)' : diff < 0 ? 'rgba(255,90,78,.15)' : 'rgba(237,231,218,.08)', color: diff > 0 ? GREEN : diff < 0 ? RED : DIM }}>
            {diff > 0 ? `▲ ${diff} more than yesterday` : diff < 0 ? `▼ ${-diff} fewer than yesterday` : 'Same as yesterday'}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginTop: 12 }}>
          {[[weekUsers, 'People this week'], [realWeek, 'Did something real this week'], [signups, 'New sign-ups this week']].map(([n, t], i) => (
            <div key={i} className="du-in" style={{ animationDelay: `${0.1 + i * 0.08}s`, background: CARD, border: `1px solid ${LINE}`, borderRadius: 20, padding: '18px 12px', textAlign: 'center' }}>
              <div style={{ fontSize: 38, fontWeight: 800 }}>{n}</div>
              <div style={{ color: DIM, fontSize: 13 }}>{t}</div>
            </div>
          ))}
        </div>

        {/* 30-day bars */}
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '30px 0 10px' }}>Last 30 days</h2>
        <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 20, padding: '18px 14px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 140 }}>
            {series.map((s, i) => {
              const isToday = i === series.length - 1
              return (
                <div key={s.d} title={`${label(s.d)}: ${s.n} used it, ${realDay(s.d)} did something real`} className="du-bar" style={{ animationDelay: `${i * 0.02}s`, flex: 1, height: `${Math.max(3, (s.n / max) * 100)}%`, borderRadius: '4px 4px 1px 1px', background: isToday ? GOLD : s.n ? `linear-gradient(to top, rgba(76,175,125,.5), ${GREEN})` : 'rgba(237,231,218,.1)', boxShadow: isToday ? '0 0 14px rgba(229,169,60,.5)' : undefined }} />
              )
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: DIM, fontSize: 11, marginTop: 8, fontFamily: MONO }}>
            <span>{label(series[0].d)}</span><span>Best day: {max === 1 && series.every((s) => s.n === 0) ? 0 : max}</span><span style={{ color: GOLD }}>Today</span>
          </div>
        </div>

        {/* Sources */}
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '30px 0 10px' }}>Where they came from <span style={{ color: DIM, fontWeight: 400 }}>· this week</span></h2>
        <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 20, padding: '8px 16px' }}>
          {sources.length === 0 && <p style={{ color: DIM, fontSize: 14, padding: '10px 0', margin: 0 }}>No one yet — this fills in as people tap around the app.</p>}
          {sources.map(([name, n], i) => (
            <div key={name} style={{ padding: '12px 0', borderBottom: i < sources.length - 1 ? `1px solid ${LINE}` : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, marginBottom: 6 }}>
                <span>{name}</span><b style={{ color: GOLD }}>{n}</b>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: 'rgba(237,231,218,.08)' }}>
                <div style={{ height: '100%', width: `${(n / srcMax) * 100}%`, borderRadius: 3, background: GOLD, animation: 'du-grow .8s ease both' }} />
              </div>
            </div>
          ))}
        </div>

        <p style={{ color: DIM, fontSize: 12, lineHeight: 1.6, marginTop: 24 }}>
          A person counts once a day, only after they tap something. Bots and link previews don&apos;t count. Your own and test accounts don&apos;t count.
          <br />Did something real = a workout, check-in or meal, or a choice tapped in Nutrition.
          <br />Instagram, TikTok, Facebook and Google show up on their own. Optional: add a tag to split up texts, e.g. <span style={{ fontFamily: MONO, color: INK }}>asaluke.io/?src=text</span>
        </p>
        <details style={{ color: DIM, fontSize: 13, marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', padding: '10px 0', color: INK }}>Accounts left out ({leftOut.length})</summary>
          {leftOut.map((name, i) => <div key={i} style={{ padding: '6px 0', borderTop: `1px solid ${LINE}`, overflowWrap: 'anywhere' }}>{name}</div>)}
        </details>
      </div>
    </div>
  )
}

import Link from 'next/link'
import { redirect, notFound } from 'next/navigation'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { localDateISO } from '@/lib/localdate'
import { getHistoryDetail } from '@/lib/workout-history'
import { buildSummary, restingPerHour, type Region } from '@/lib/workout-summary'
import { formatLb } from '@/lib/weight-picker'
import WorkoutShare from '@/components/WorkoutShare'

export const dynamic = 'force-dynamic'

// Workout summary (2026-12-13, Asa approved the mockup: "make it look
// professional"). Same screen after she finishes and from My workouts:
// her numbers, what got better, muscles worked, every move, then
// "Do this workout again" and Share. Numbers come from lib/workout-summary.ts.
const INK = '#EDE7DA', MUTE = 'rgba(237,231,218,.55)', LINE = 'rgba(237,231,218,.10)', GOLD = '#E5A93C', MINT = '#1EE38A', BG = '#021F16'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const cap = { fontSize: 11, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase' as const, color: MUTE }
const num = { fontFamily: HEAD, fontStyle: 'italic' as const, fontWeight: 700, lineHeight: 1 }
const fmt = (n: number) => n.toLocaleString('en-US')

function Body({ on }: { on: Set<Region> }) {
  const c = (r: Region) => (on.has(r) ? GOLD : 'rgba(237,231,218,.16)')
  return (
    <svg width="64" height="118" viewBox="0 0 70 120" aria-hidden>
      <circle cx="35" cy="12" r="9" fill="rgba(237,231,218,.16)" />
      <rect x="20" y="23" width="30" height="8" rx="4" fill={c('shoulders')} />
      <rect x="22" y="30" width="26" height="14" rx="5" fill={on.has('chest') ? GOLD : on.has('back') ? 'rgba(229,169,60,.6)' : 'rgba(237,231,218,.16)'} />
      <rect x="24" y="45" width="22" height="13" rx="5" fill={c('core')} />
      <rect x="10" y="26" width="9" height="30" rx="4.5" fill={c('arms')} />
      <rect x="51" y="26" width="9" height="30" rx="4.5" fill={c('arms')} />
      <rect x="23" y="59" width="24" height="13" rx="6.5" fill={c('legs')} />
      <rect x="23" y="68" width="11" height="46" rx="5.5" fill={c('legs')} />
      <rect x="36" y="68" width="11" height="46" rx="5.5" fill={c('legs')} />
    </svg>
  )
}

export default async function WorkoutSummaryPage({ params }: { params: { id: string } }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirect=/plan/workout/history')
  const svc = createServiceClient()
  let { data: enrollment } = await svc.from('challenge_enrollments').select('id').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!enrollment && user.email) {
    const { data: byEmail } = await svc.from('challenge_enrollments').select('id').eq('email', user.email).order('created_at', { ascending: false }).limit(1).maybeSingle()
    enrollment = byEmail || null
  }
  if (!enrollment) redirect('/plan')

  const w = await getHistoryDetail(enrollment.id as string, String(params.id || ''))
  if (!w) notFound()
  const { data: intake } = await svc.from('challenge_intake').select('weight_lbs, height_in, age, sex, experience_level').eq('enrollment_id', enrollment.id).maybeSingle()
  const level = intake?.experience_level === 'advanced' ? 3 : intake?.experience_level === 'intermediate' ? 2 : 1
  const s = await buildSummary(enrollment.id as string, w, { perHour: restingPerHour(intake), level, startedAt: w.createdAt })

  const d = new Date(w.date + 'T12:00:00Z')
  const when = w.date === localDateISO() ? 'Today' : `${WD[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
  const canAgain = w.blocks.some((b) => b.kind === 'exercise')
  const stats = [
    s.minutes ? { value: String(s.minutes), label: 'Minutes' } : null,
    s.calories ? { value: fmt(s.calories), label: 'Calories*' } : null,
    s.lbsLifted ? { value: fmt(s.lbsLifted), label: 'Lbs lifted' } : null,
  ].filter(Boolean) as { value: string; label: string }[]
  const shareStats = [
    ...stats.map((x) => ({ value: x.value, label: x.label.replace('*', '') })),
    ...(s.records ? [{ value: String(s.records), label: s.records === 1 ? 'New record' : 'New records', accent: true }] : []),
  ].slice(0, 3)

  return (
    <div className="max-w-md mx-auto px-6 pt-4 pb-10" style={{ color: INK, background: BG, minHeight: '100dvh' }}>
      <div className="flex items-center justify-between">
        <Link href="/plan/workout/history" aria-label="Back to my workouts" className="nf-press w-11 h-11 -ml-2 rounded-full flex items-center justify-center">
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </Link>
        <span style={{ fontSize: 12, fontWeight: 600, color: MINT }}>Saved</span>
      </div>
      <span style={{ ...cap, display: 'block', marginTop: 6 }}>{when}</span>
      <h1 style={{ margin: '10px 0 0', fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 44, lineHeight: 0.92, textTransform: 'uppercase' }}>{w.title}</h1>

      {stats.length > 0 && (
        <div className="grid mt-7" style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)`, borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          {stats.map((x, i) => (
            <div key={x.label} style={{ padding: '18px 0', ...(i ? { borderLeft: `1px solid ${LINE}`, paddingLeft: 16 } : {}) }}>
              <span style={{ ...num, fontSize: 40, display: 'block' }}>{x.value}</span>
              <span style={{ ...cap, display: 'block', marginTop: 6 }}>{x.label}</span>
            </div>
          ))}
        </div>
      )}
      {s.calories && <p style={{ fontSize: 11.5, color: MUTE, marginTop: 10, lineHeight: 1.5 }}>*Estimated for you: your weight, height and age, the {s.minutes} minutes you trained and your level.</p>}

      {(s.records > 0 || s.bestGain) && (
        <div className="grid grid-cols-2 mt-4 rounded-2xl overflow-hidden" style={{ gap: 1, background: LINE }}>
          <div style={{ background: BG, padding: 14 }}><span style={{ ...num, fontSize: 28, color: GOLD }}>{s.records}</span><span style={{ ...cap, display: 'block', marginTop: 4, letterSpacing: '.08em' }}>{s.records === 1 ? 'New record' : 'New records'}</span></div>
          <div style={{ background: BG, padding: 14 }}><span style={{ ...num, fontSize: 28, color: GOLD }}>{s.bestGain ? `+${formatLb(s.bestGain.lb)} lb` : '—'}</span><span style={{ ...cap, display: 'block', marginTop: 4, letterSpacing: '.08em' }}>{s.bestGain ? `${s.bestGain.name} vs last time` : 'vs last time'}</span></div>
        </div>
      )}

      {s.muscles.length > 0 && (<>
        <div style={{ ...cap, margin: '30px 0 12px' }}>Muscles worked</div>
        <div className="flex items-center" style={{ gap: 18 }}>
          <Body on={s.regions} />
          <div className="flex flex-col" style={{ gap: 8, fontSize: 14 }}>
            {s.muscles.map((m) => <span key={m} className="flex items-center"><span style={{ width: 8, height: 8, borderRadius: 2, background: GOLD, marginRight: 10 }} />{m}</span>)}
          </div>
        </div>
      </>)}

      <div className="flex justify-between" style={{ margin: '30px 0 4px' }}><span style={cap}>Moves</span>{Object.keys(s.deltas).length > 0 && <span style={cap}>vs last time</span>}</div>
      {w.rows.length === 0 && <p style={{ fontSize: 14, color: MUTE, padding: '12px 0' }}>You finished this one. The moves weren&apos;t saved back then. New workouts save every move.</p>}
      {w.rows.map((r) => {
        const reps = r.sets.map((x) => x.reps).filter((x): x is number => !!x)
        const top = Math.max(0, ...r.sets.map((x) => x.lb || 0))
        const same = reps.length && reps.every((x) => x === reps[0])
        const line = r.sets.length
          ? `${reps.length ? `${r.sets.length} × ${same ? reps[0] : reps.join(', ')}` : `${r.sets.length} set${r.sets.length === 1 ? '' : 's'}`}${top ? ` · ${formatLb(top)} lb` : ''}`
          : r.plan ? r.plan : ''
        const dl = s.deltas[r.name]
        return (
          <div key={r.name} className="flex items-center justify-between" style={{ padding: '14px 0', borderBottom: `1px solid ${LINE}` }}>
            <div className="min-w-0">
              <span style={{ fontSize: 15, fontWeight: 500 }}>{r.name}</span>
              {dl?.record && <span style={{ display: 'inline-block', fontSize: 10, fontWeight: 700, letterSpacing: '.1em', color: BG, background: GOLD, borderRadius: 4, padding: '2px 5px', marginLeft: 6, verticalAlign: 2 }}>PR</span>}
              {line && <span style={{ display: 'block', fontSize: 12.5, color: MUTE, marginTop: 3 }}>{line}</span>}
            </div>
            {dl && <span className="shrink-0" style={{ fontSize: 12, fontWeight: 600, color: dl.lbUp ? MINT : MUTE }}>{dl.lbUp ? `+${formatLb(dl.lbUp)} lb` : 'Same'}</span>}
          </div>
        )
      })}

      <div className="flex flex-col" style={{ gap: 10, marginTop: 28 }}>
        {canAgain && (
          <Link href={`/plan/workout?again=${encodeURIComponent(w.id)}`} className="nf-press flex items-center justify-center rounded-full" style={{ height: 54, background: INK, color: BG, fontWeight: 600, fontSize: 15 }}>Do this workout again</Link>
        )}
        {shareStats.length > 0 && <WorkoutShare title={w.title} stats={shareStats} />}
        {canAgain && <p style={{ margin: 0, fontSize: 12.5, color: MUTE, textAlign: 'center' }}>Same moves. Your newest weights are filled in.</p>}
      </div>
    </div>
  )
}

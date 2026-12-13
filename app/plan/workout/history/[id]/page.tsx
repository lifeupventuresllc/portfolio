import Link from 'next/link'
import { redirect, notFound } from 'next/navigation'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { localDateISO } from '@/lib/localdate'
import { getHistoryDetail } from '@/lib/workout-history'
import { formatLb } from '@/lib/weight-picker'

export const dynamic = 'force-dynamic'

// One finished workout (2026-12-13): every move with the sets, reps and
// weights she used, and one big button: "Do this workout again".
const INK = '#EDE7DA', GOLD = '#E5A93C', HOT = '#FFB21E', MINT = '#1EE38A', BG = '#021F16', MUTE = 'rgba(237,231,218,.72)'
const KB_BLUE = '#7FC8FF'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"
const tagColor = (t: string | null) => (t === 'Kettlebell' ? KB_BLUE : t === 'No weights' ? MINT : t === 'Dumbbells' ? GOLD : INK)
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const WD = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

export default async function WorkoutHistoryDetail({ params }: { params: { id: string } }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirect=/plan/workout/history')
  const svc = createServiceClient()
  let { data: enrollment } = await svc.from('challenge_enrollments').select('id').eq('user_id', user.id).order('created_at', { ascending: false }).maybeSingle()
  if (!enrollment && user.email) {
    const { data: byEmail } = await svc.from('challenge_enrollments').select('id').eq('email', user.email).order('created_at', { ascending: false }).maybeSingle()
    enrollment = byEmail || null
  }
  if (!enrollment) redirect('/plan')

  const w = await getHistoryDetail(enrollment.id as string, String(params.id || ''))
  if (!w) notFound()
  const d = new Date(w.date + 'T12:00:00Z')
  const when = w.date === localDateISO() ? 'TODAY' : `${WD[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
  const setCount = w.rows.reduce((t, r) => t + r.sets.length, 0)
  const canAgain = w.blocks.some((b) => b.kind === 'exercise')

  return (
    <div className="max-w-md mx-auto px-5 pt-4 pb-8 flex flex-col gap-3" style={{ color: INK, background: BG, minHeight: '100dvh' }}>
      <Link href="/plan/workout/history" aria-label="Back to my workouts" className="nf-press w-11 h-11 rounded-full flex items-center justify-center" style={{ background: 'rgba(237,231,218,.06)' }}>
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
      </Link>
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-2" style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: '.1em', color: MINT }}>
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={MINT} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
          DONE · {when}
        </span>
        <h1 className="nf-head" style={{ margin: 0, fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 52, lineHeight: 0.88, textTransform: 'uppercase' }}>{w.title}</h1>
        <span className="text-[15px]" style={{ color: MUTE }}>
          {[w.minutes ? `${w.minutes} min` : '', `${w.rows.length} move${w.rows.length === 1 ? '' : 's'}`, setCount ? `${setCount} sets` : ''].filter(Boolean).join(' · ')}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        {w.rows.length === 0 && (
          <div className="rounded-2xl px-4 py-3 text-[15px]" style={{ background: 'rgba(237,231,218,.05)', border: '1px solid rgba(237,231,218,.14)' }}>
            You finished this one. The moves weren&apos;t saved back then, so it can&apos;t be done again. New workouts save every move.
          </div>
        )}
        {w.rows.map((r) => {
          const reps = r.sets.map((s) => s.reps).filter((x): x is number => !!x)
          const lbs = r.sets.map((s) => s.lb).filter((x): x is number => !!x)
          const top = lbs.length ? Math.max(...lbs) : 0
          const line = r.sets.length
            ? `${r.sets.length} set${r.sets.length === 1 ? '' : 's'}${reps.length ? ` · ${reps.join(', ')} reps` : ''}`
            : r.plan ? `Planned ${r.plan}` : ''
          return (
            <div key={r.name} className="flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5" style={{ background: 'rgba(237,231,218,.05)', border: '1px solid rgba(237,231,218,.14)' }}>
              <span className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[16px] font-bold">{r.name}</span>
                {line && <span className="text-[13px]" style={{ color: MUTE }}>{line}</span>}
              </span>
              <span className="shrink-0 flex flex-col items-end">
                <span style={{ fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 24, lineHeight: 1 }}>{top ? `${formatLb(top)} LB` : r.tag === 'No weights' ? 'Body' : ''}</span>
                {r.tag && <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: '.08em', color: tagColor(r.tag) }}>{r.tag.toUpperCase()}</span>}
              </span>
            </div>
          )
        })}
      </div>

      {canAgain && (
        <div className="flex flex-col gap-2 pt-2">
          <Link href={`/plan/workout?again=${encodeURIComponent(w.id)}`} className="rw-cta nf-press flex items-center justify-center w-full h-16 rounded-full uppercase"
            style={{ fontFamily: MONO, fontWeight: 700, letterSpacing: '.1em', fontSize: 16, background: HOT, color: BG }}>Do this workout again</Link>
          <p className="text-[13px] text-center" style={{ margin: 0, color: MUTE }}>Same moves. Your newest weights are filled in.</p>
        </div>
      )}
    </div>
  )
}

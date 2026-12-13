import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { localDateISO, addDaysISO } from '@/lib/localdate'
import { listHistory, doneDays } from '@/lib/workout-history'

export const dynamic = 'force-dynamic'

// "My workouts" (2026-12-13, Asa approved: "make it simple to use and
// access"). One tap from Home. This month as a calendar of done days, then
// the last 30 days as a list (?all=1 = everything). Tap one → see it → do it again.
const INK = '#EDE7DA', GOLD = '#E5A93C', HOT = '#FFB21E', MINT = '#1EE38A', BG = '#021F16', CARD = '#0A3124', MUTE = 'rgba(237,231,218,.72)'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WD = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

const dateLabel = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z')
  return `${WD[d.getUTCDay()]} · ${MONTHS[d.getUTCMonth()].slice(0, 3).toUpperCase()} ${d.getUTCDate()}`
}

function Check({ size = 16 }: { size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={BG} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
}

export default async function WorkoutHistoryPage({ searchParams }: { searchParams?: { [key: string]: string | string[] | undefined } }) {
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

  const all = searchParams?.all === '1'
  const today = localDateISO()
  const monthStart = today.slice(0, 8) + '01'
  const [items, monthDone] = await Promise.all([
    listHistory(enrollment.id as string, all ? null : 30),
    doneDays(enrollment.id as string, monthStart),
  ])
  const total = all ? items.length : (await listHistory(enrollment.id as string, null)).length

  // This month, Monday first.
  const y = Number(today.slice(0, 4)), mo = Number(today.slice(5, 7))
  const firstDow = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7
  const daysIn = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  const cells = Array.from({ length: Math.ceil((firstDow + daysIn) / 7) * 7 }, (_, i) => {
    const n = i - firstDow + 1
    if (n < 1 || n > daysIn) return null
    const iso = addDaysISO(monthStart, n - 1)
    return { n, done: monthDone.has(iso), today: iso === today, future: iso > today }
  })

  return (
    <div className="max-w-md mx-auto px-5 pt-4 pb-8 flex flex-col gap-4" style={{ color: INK, background: BG, minHeight: '100dvh' }}>
      <Link href="/plan" aria-label="Back to Home" className="nf-press w-11 h-11 rounded-full flex items-center justify-center" style={{ background: 'rgba(237,231,218,.06)' }}>
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
      </Link>
      <div className="flex flex-col gap-1.5">
        <h1 className="nf-head" style={{ margin: 0, fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 52, lineHeight: 0.88, textTransform: 'uppercase' }}>My workouts</h1>
        <p className="text-[15px]" style={{ margin: 0 }}>
          {total ? <><b style={{ color: HOT }}>{total} done.</b> Every one counts.</> : 'Finish a workout and it shows up here.'}
        </p>
      </div>

      <div className="rounded-[22px] px-3.5 pt-3.5 pb-3 flex flex-col gap-2" style={{ background: CARD, border: '1px solid rgba(255,178,30,.18)' }}>
        <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: '.12em', color: GOLD }}>{MONTHS[mo - 1].toUpperCase()}</span>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, color: MUTE }}>{d}</span>)}
          {cells.map((c, i) => c ? (
            <span key={i} aria-label={`${MONTHS[mo - 1]} ${c.n}${c.done ? ', workout done' : ''}${c.today ? ', today' : ''}`}
              className="h-8 rounded-full flex items-center justify-center text-[13px] font-bold"
              style={{ background: c.done ? MINT : 'transparent', color: c.done ? BG : c.future ? 'rgba(237,231,218,.4)' : INK, border: `1.5px solid ${c.today ? HOT : 'transparent'}` }}>{c.n}</span>
          ) : <span key={i} />)}
        </div>
        <span className="flex gap-3.5 text-[13px]" style={{ color: MUTE }}>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full" style={{ background: MINT }} />Done</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full" style={{ border: `1.5px solid ${HOT}` }} />Today</span>
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: '.12em', color: MUTE }}>{all ? 'ALL YOUR WORKOUTS' : 'LAST 30 DAYS'}</span>
        {items.length === 0 && (
          <div className="rounded-[18px] px-4 py-4 text-[15px]" style={{ background: 'rgba(237,231,218,.05)', border: '1px solid rgba(237,231,218,.14)' }}>
            {all ? 'No workouts yet.' : 'No workouts in the last 30 days.'} Your next one will show up here.
          </div>
        )}
        {items.map((it) => (
          <Link key={it.id} href={`/plan/workout/history/${it.id}`} className="nf-press flex items-center gap-3 rounded-[18px] px-3.5 py-3" style={{ background: 'rgba(237,231,218,.05)', border: '1px solid rgba(237,231,218,.14)' }}>
            <span className="shrink-0 w-[34px] h-[34px] rounded-full flex items-center justify-center" style={{ background: MINT }}><Check /></span>
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: '.1em', color: MUTE }}>{it.date === today ? 'TODAY' : dateLabel(it.date)}</span>
              <span className="text-[17px] font-bold truncate">{it.title}</span>
              <span className="text-[13px]" style={{ color: MUTE }}>{[it.minutes ? `${it.minutes} min` : '', it.moves ? `${it.moves} move${it.moves === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'Done'}</span>
            </span>
            <span aria-hidden className="text-[22px]" style={{ color: HOT }}>›</span>
          </Link>
        ))}
        {!all && total > items.length && (
          <Link href="/plan/workout/history?all=1" className="self-center py-3 text-[15px] font-bold" style={{ color: HOT }}>See older ›</Link>
        )}
      </div>

      {user.is_anonymous && (
        <p className="text-[14px] rounded-2xl px-4 py-3" style={{ margin: 0, background: 'rgba(229,169,60,.12)', border: '1px solid rgba(229,169,60,.4)' }}>
          <Link href="/plan/save" className="font-bold underline underline-offset-4" style={{ color: HOT }}>Save your account</Link> to keep your history.
        </p>
      )}
    </div>
  )
}

import { redirect } from 'next/navigation'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { getTimezone, localDateISO, addDaysISO } from '@/lib/localdate'
import { buildWeek, weekStart, weekRangeLabel, type ReflectRow } from '@/lib/reflection'
import { streakDetail } from '@/lib/streak'
import { loadDrops, shieldDatesFrom } from '@/lib/reward-drop'
import WeekReflection from '@/components/WeekReflection'

export const dynamic = 'force-dynamic'

// "Your Week" (lib/reflection.ts): her taps from the Daily Follow-up plus her
// real numbers (workouts, days, meals, streak), on one calm page she can
// download. Mon–Sat it's "this week so far"; on a Monday with nothing tapped
// yet it shows last week instead.
export default async function ReflectionPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirect=/plan/reflection')
  const svc = createServiceClient()
  let { data: enrollment } = await svc.from('challenge_enrollments').select('id, name').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!enrollment && user.email) {
    const { data: byEmail } = await svc.from('challenge_enrollments').select('id, name').eq('email', user.email).order('created_at', { ascending: false }).limit(1).maybeSingle()
    enrollment = byEmail || null
  }
  if (!enrollment) redirect('/plan')

  const tz = getTimezone()
  const today = localDateISO(tz)
  const thisWeek = weekStart(today)
  const from = addDaysISO(thisWeek, -14)
  const [{ data: rows }, { data: daily }, { data: focusRows }, { data: food }, drops] = await Promise.all([
    svc.from('challenge_progress').select('logged_on, measurements').eq('enrollment_id', enrollment.id).eq('note', '__reflect__').gte('logged_on', from).lte('logged_on', today),
    svc.from('challenge_progress').select('logged_on, measurements').eq('enrollment_id', enrollment.id).eq('note', '__daily__'),
    svc.from('challenge_progress').select('logged_on, measurements').eq('enrollment_id', enrollment.id).eq('note', '__focus__').gte('logged_on', addDaysISO(thisWeek, -7)),
    svc.from('challenge_food_log').select('logged_on').eq('enrollment_id', enrollment.id).gte('logged_on', from).lte('logged_on', today),
    loadDrops(svc, enrollment.id as string),
  ])
  const reflect = (rows || []) as ReflectRow[]
  const hasThisWeek = reflect.some((r) => r.logged_on >= thisWeek)
  const weekOf = !hasThisWeek && today === thisWeek ? addDaysISO(thisWeek, -7) : thisWeek
  const dailyRows = (daily || []) as { logged_on: string; measurements: { workout?: boolean } | null }[]
  const dailyDates = new Set(dailyRows.map((d) => d.logged_on))
  const summary = buildWeek(reflect, dailyDates, weekOf === thisWeek ? today : addDaysISO(weekOf, 6), weekOf)

  // Her real numbers, this week vs the weeks before (2026-12-24, Asa: "so they
  // can see what they've done, where they progressed").
  const inWeek = (d: string, back: number) => { const ws = addDaysISO(weekOf, -7 * back); return d >= ws && d <= addDaysISO(ws, 6) }
  const workouts = [2, 1, 0].map((b) => dailyRows.filter((r) => r.measurements?.workout && inWeek(r.logged_on, b)).length)
  const showedLast = buildWeek(reflect, dailyDates, addDaysISO(weekOf, -1), addDaysISO(weekOf, -7)).showed
  const meals = [1, 0].map((b) => (food || []).filter((f) => inWeek(f.logged_on as string, b)).length)
  const { streak } = streakDetail(dailyDates, today, shieldDatesFrom(drops.drops))

  const focusFor = (w: string) => ((focusRows || []).find((f) => f.logged_on === w)?.measurements as { focus?: string } | null)?.focus || null
  const firstName = (enrollment.name || user.email?.split('@')[0] || 'there').split(' ')[0]

  return (
    <WeekReflection
      firstName={firstName}
      range={weekRangeLabel(weekOf)}
      summary={summary}
      stats={{ workouts, showedLast, meals, streak }}
      chosen={focusFor(thisWeek)}
      lastFocus={weekOf === thisWeek ? focusFor(addDaysISO(thisWeek, -7)) : null}
      isThisWeek={weekOf === thisWeek}
    />
  )
}

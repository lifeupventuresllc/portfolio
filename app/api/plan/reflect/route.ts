import { NextRequest, NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { getTimezone, localDateISO } from '@/lib/localdate'
import { cleanBlockers, cleanHelped, weekStart } from '@/lib/reflection'

export const dynamic = 'force-dynamic'

// Daily Follow-up save (lib/reflection.ts). One '__reflect__' row per day: a
// second save the same day replaces the first. 'focus' saves her one gentle
// step for next week from the Your Week page.
async function who() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const svc = createServiceClient()
  let { data: enrollment } = await svc.from('challenge_enrollments').select('id').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!enrollment && user.email) {
    const { data: byEmail } = await svc.from('challenge_enrollments').select('id').eq('email', user.email).order('created_at', { ascending: false }).limit(1).maybeSingle()
    enrollment = byEmail || null
  }
  return enrollment ? { svc, user, enrollmentId: enrollment.id as string } : null
}

export async function POST(req: NextRequest) {
  const w = await who()
  if (!w) return NextResponse.json({ error: 'Please log in.' }, { status: 401 })
  const { svc, user, enrollmentId } = w
  const body = await req.json().catch(() => ({}))
  const today = localDateISO(getTimezone())

  if (body.action === 'focus') {
    const focus = String(body.focus || '').slice(0, 80).trim()
    if (!focus) return NextResponse.json({ error: 'Pick one.' }, { status: 400 })
    const week = weekStart(today)
    await svc.from('challenge_progress').delete().eq('enrollment_id', enrollmentId).eq('note', '__focus__').eq('logged_on', week)
    const { error } = await svc.from('challenge_progress').insert({ enrollment_id: enrollmentId, user_id: user.id, logged_on: week, note: '__focus__', measurements: { week, focus } })
    if (error) return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  const mood = Math.round(Number(body.mood))
  if (!(mood >= 1 && mood <= 5)) return NextResponse.json({ error: 'Pick a face.' }, { status: 400 })
  const measurements = { mood, helped: cleanHelped(body.helped), blockers: cleanBlockers(body.blockers) }
  await svc.from('challenge_progress').delete().eq('enrollment_id', enrollmentId).eq('note', '__reflect__').eq('logged_on', today)
  const { error } = await svc.from('challenge_progress').insert({ enrollment_id: enrollmentId, user_id: user.id, logged_on: today, note: '__reflect__', measurements })
  if (error) return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })

  const ws = weekStart(today)
  const { count } = await svc.from('challenge_progress').select('id', { count: 'exact', head: true })
    .eq('enrollment_id', enrollmentId).eq('note', '__reflect__').gte('logged_on', ws).lte('logged_on', today)
  return NextResponse.json({ ok: true, daysThisWeek: count || 1 })
}

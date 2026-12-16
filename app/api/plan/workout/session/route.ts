import { NextRequest, NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { cleanBlocks, cleanSets, saveSession, getHistoryDetail } from '@/lib/workout-history'
import { buildSummary, restingPerHour } from '@/lib/workout-summary'

// One finished workout → her history (migration 056, lib/workout-history.ts).
// Sent by WorkoutPlayer's finish() next to the /api/plan/daily done-day save,
// which is what counts it for her streak and week. Before 056 is run this
// answers { saved: false } and the history page falls back to the done days.
export async function POST(request: NextRequest) {
  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please log in.' }, { status: 401 })
    const svc = createServiceClient()
    let { data: enrollment } = await svc.from('challenge_enrollments').select('id')
      .eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!enrollment && user.email) {
      const { data: byEmail } = await svc.from('challenge_enrollments').select('id')
        .eq('email', user.email).order('created_at', { ascending: false }).limit(1).maybeSingle()
      enrollment = byEmail || null
    }
    if (!enrollment) return NextResponse.json({ error: 'No enrollment found.' }, { status: 404 })

    const body = await request.json().catch(() => ({}))
    const blocks = cleanBlocks(body.blocks)
    if (!blocks.some((b) => b.kind === 'exercise')) return NextResponse.json({ ok: true, saved: false })
    const minutes = Number(body.minutes)
    const res = await saveSession(svc, {
      enrollmentId: enrollment.id as string, userId: user.id,
      title: typeof body.title === 'string' ? body.title : 'Workout',
      minutes: Number.isFinite(minutes) && minutes > 0 && minutes < 600 ? Math.round(minutes) : undefined,
      blocks, sets: cleanSets(body.sets),
      replayOf: typeof body.replayOf === 'string' ? body.replayOf : undefined,
    })
    return NextResponse.json({ ok: true, saved: res.ok, id: res.id })
  } catch (error) {
    console.error('workout session save error:', error)
    return NextResponse.json({ ok: true, saved: false })
  }
}

// The finish screen's summary (2026-12-15): same numbers as the summary page.
export async function GET(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id') || ''
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please log in.' }, { status: 401 })
    const svc = createServiceClient()
    let { data: enrollment } = await svc.from('challenge_enrollments').select('id')
      .eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!enrollment && user.email) {
      const { data: byEmail } = await svc.from('challenge_enrollments').select('id')
        .eq('email', user.email).order('created_at', { ascending: false }).limit(1).maybeSingle()
      enrollment = byEmail || null
    }
    if (!enrollment) return NextResponse.json({ error: 'No enrollment found.' }, { status: 404 })
    const w = await getHistoryDetail(enrollment.id as string, id)
    if (!w) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    const { data: intake } = await svc.from('challenge_intake').select('weight_lbs, height_in, age, sex, experience_level').eq('enrollment_id', enrollment.id).maybeSingle()
    const level = intake?.experience_level === 'advanced' ? 3 : intake?.experience_level === 'intermediate' ? 2 : 1
    const s = await buildSummary(enrollment.id as string, w, { perHour: restingPerHour(intake), level, startedAt: w.createdAt })
    return NextResponse.json({
      id: w.id, title: w.title, minutes: s.minutes, calories: s.calories, lbsLifted: s.lbsLifted, records: s.records, bestGain: s.bestGain,
      rows: w.rows.map((r) => {
        const reps = r.sets.map((x) => x.reps).filter((x): x is number => !!x)
        const top = Math.max(0, ...r.sets.map((x) => x.lb || 0))
        return { name: r.name, sets: r.sets.length, reps: reps[0] || null, lb: top || null }
      }),
    })
  } catch (error) {
    console.error('workout session summary error:', error)
    return NextResponse.json({ error: 'Could not load.' }, { status: 500 })
  }
}

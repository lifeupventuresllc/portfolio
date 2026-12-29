import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'

export const dynamic = 'force-dynamic'

// "Mark fixed" on the admin home: clears every report behind one problem.
// Nothing is deleted. If it breaks again, new reports bring it back.
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 1000) : [])

export async function PATCH(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const reports = ids(body.reports), pulses = ids(body.pulses)
  for (let i = 0; i < reports.length; i += 100) {
    const { error } = await svc.from('app_feedback').update({ status: 'resolved' }).in('id', reports.slice(i, i + 100))
    if (error) return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })
  }
  for (let i = 0; i < pulses.length; i += 100) {
    const { data, error } = await svc.from('challenge_progress').select('id, measurements').eq('note', '__feedback__').in('id', pulses.slice(i, i + 100))
    if (error) return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })
    const done = await Promise.all((data || []).map((r) => svc.from('challenge_progress').update({ measurements: { ...(r.measurements || {}), resolved: true } }).eq('id', r.id)))
    if (done.some((d) => d.error)) return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

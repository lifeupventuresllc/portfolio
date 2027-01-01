import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { sendWeeklyReport } from '@/lib/email'
import { laDay } from '@/lib/real-users'
import { addDays, buildReport, readReport } from '@/lib/mm/report'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

// "Email me this one now" on /admin/report. Only ever goes to our own inbox.
export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { week } = await req.json().catch(() => ({}))
  const today = laDay(new Date())
  const r = (typeof week === 'string' && (await readReport(svc, week))) || (await buildReport(svc, addDays(today, -6), today))
  const error = await sendWeeklyReport(r)
  return error ? NextResponse.json({ error }, { status: 502 }) : NextResponse.json({ ok: true })
}

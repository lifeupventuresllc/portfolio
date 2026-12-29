import { NextRequest, NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

// Problems the app caught by itself (components/ProblemCatcher.tsx). Saved next
// to user bug reports in app_feedback with an [AUTO:kind] tag, so /admin can rank
// both together. Open to signed-out visitors (login can break too), so it is kept
// small: same problem once a day per person, and 200 rows a day in total.
const DAILY_CAP = 200
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v : '')
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
  .replace(/https?:\/\/\S+/g, (u) => u.split('?')[0])
  .replace(/\d{7,}/g, '[number]')
  .replace(/\s+/g, ' ').trim().slice(0, n)

export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (!origin || new URL(origin).host !== req.headers.get('host')) return NextResponse.json({ ok: false }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const kind = ['video', 'error', 'server'].includes(body.kind) ? body.kind : null
  const detail = clean(body.detail, 300)
  const screen = clean(body.screen, 200).split('?')[0]
  if (!kind || !detail || !screen.startsWith('/')) return NextResponse.json({ ok: false }, { status: 400 })

  const { data: { user } } = await createClient().auth.getUser()
  const svc = createServiceClient()
  const message = `[AUTO:${kind}] ${detail}`
  const since = new Date(Date.now() - 864e5).toISOString()
  let same = svc.from('app_feedback').select('id', { count: 'exact', head: true }).eq('message', message).eq('screen', screen).gte('created_at', since)
  same = user ? same.eq('user_id', user.id) : same.is('user_id', null)
  const [a, b] = await Promise.all([
    same,
    svc.from('app_feedback').select('id', { count: 'exact', head: true }).like('message', '[AUTO:%').gte('created_at', since),
  ])
  if (a.error || b.error) return NextResponse.json({ ok: false }, { status: 503 })
  if ((a.count || 0) > 0 || (b.count || 0) >= DAILY_CAP) return NextResponse.json({ ok: true, saved: false })

  const ua = req.headers.get('user-agent') || ''
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other'
  const { error } = await svc.from('app_feedback').insert({ user_id: user?.id ?? null, email: user?.email ?? null, message, screen, os, app_version: (process.env.VERCEL_GIT_COMMIT_SHA || 'dev').slice(0, 7) })
  return NextResponse.json({ ok: !error, saved: !error })
}

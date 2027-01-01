import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { appName, bufferCheck, bufferReady, bufferTest, refreshChannels } from '@/lib/mm/buffer'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 180

// Buffer card on /admin/machine: GET = which apps are connected + last posts. POST = send the latest reel to one app now.
export async function GET() {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!bufferReady()) return NextResponse.json({ ready: false, apps: [], posts: [] })
  let apps: { app: string; label: string; name: string }[] = [], error: string | null = null
  try {
    await bufferCheck(svc)
    apps = (await refreshChannels(svc)).map((c) => ({ app: c.service, label: appName(`bf:${c.service}`), name: c.name }))
  } catch (e) { error = e instanceof Error ? e.message : 'Buffer did not answer' }
  const { data: posts } = await svc.from('scheduled_posts').select('id, account, ig_kind, caption, status, error_message, scheduled_at, published_at').like('account', 'bf:%').order('created_at', { ascending: false }).limit(8)
  return NextResponse.json({ ready: true, apps, error, posts: (posts || []).map((p) => ({ ...p, label: appName(p.account), caption: p.ig_kind === 'story' ? 'Story' : p.caption })) })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  if (typeof body.app !== 'string') return NextResponse.json({ error: 'Which app?' }, { status: 400 })
  const error = await bufferTest(svc, body.app).catch((e) => (e instanceof Error ? e.message : 'unknown error'))
  return error ? NextResponse.json({ error }, { status: 502 }) : NextResponse.json({ ok: true })
}

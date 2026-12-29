import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { TT_ACCOUNT, ttAccount, ttPublish } from '@/lib/mm/tiktok'

export const dynamic = 'force-dynamic'
export const maxDuration = 180

// TikTok card on /admin/machine: GET = connected? + last copies. POST test = post the latest Instagram reel to TikTok now.
export async function GET() {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const keys = !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET)
  const acct = keys ? await ttAccount(svc).catch(() => null) : null
  const { data: posts } = await svc.from('scheduled_posts').select('id, caption, status, error_message, scheduled_at, published_at').eq('account', TT_ACCOUNT).order('created_at', { ascending: false }).limit(6)
  return NextResponse.json({ keys, connected: !!acct, name: acct?.account_name || null, posts: posts || [] })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  if (body.action !== 'test') return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  const acct = await ttAccount(svc)
  if (!acct) return NextResponse.json({ error: 'Connect TikTok first.' }, { status: 400 })
  const { data: p } = await svc.from('scheduled_posts').select('id, caption, hashtags, media_url, pillar, keyword').eq('account', 'lyfeupfitness').eq('ig_kind', 'reel').eq('status', 'published').neq('media_type', 'image').order('published_at', { ascending: false }).limit(1).maybeSingle()
  if (!p?.media_url) return NextResponse.json({ error: 'No Instagram reel to copy yet.' }, { status: 400 })
  const { data: row } = await svc.from('scheduled_posts').insert({ platform: 'tiktok', content_type: 'reel', account: TT_ACCOUNT, ig_kind: 'reel', caption: p.caption || '', hashtags: p.hashtags, media_url: p.media_url, media_type: 'video', pillar: p.pillar, keyword: p.keyword, scheduled_at: new Date().toISOString(), status: 'publishing', claimed_at: new Date().toISOString(), batch_id: p.id }).select('id').single()
  const tags = p.hashtags ? String(p.hashtags).split(/\s+/).filter((t: string) => t.startsWith('#')).slice(0, 5).join(' ') : ''
  const r = await ttPublish(acct.access_token, p.media_url, tags ? `${p.caption}\n\n${tags}` : (p.caption || ''))
  if (row) await svc.from('scheduled_posts').update('id' in r
    ? { status: 'published', published_at: new Date().toISOString(), published_id: r.id, error_message: r.privacy === 'SELF_ONLY' ? 'Posted as private (TikTok has not approved the app yet)' : null }
    : { status: 'failed', error_message: r.error.slice(0, 500) }).eq('id', row.id)
  return NextResponse.json('id' in r ? { ok: true, privacy: r.privacy } : { error: r.error }, { status: 'id' in r ? 200 : 502 })
}

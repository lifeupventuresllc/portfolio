import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { ACCOUNTS, COMMENT_KEYWORDS, type Account } from '@/lib/mm/messages'
import { KINDS_FOR, PILLARS, nextOpenSlot, writeCaption } from '@/lib/mm/content'
import { voiceText } from '@/lib/mm/voice'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const isAccount = (a: unknown): a is Account => ACCOUNTS.includes(a as Account)

export async function GET(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const account = req.nextUrl.searchParams.get('account') || 'lyfeupfitness'
  const { data, error } = await svc.from('scheduled_posts')
    .select('id, ig_kind, pillar, keyword, caption, media_url, media_type, scheduled_at, status, error_message, published_at')
    .eq('account', account).neq('status', 'draft').gte('scheduled_at', new Date(Date.now() - 3 * 864e5).toISOString())
    .order('scheduled_at').limit(200)
  if (error) return NextResponse.json({ ready: false, posts: [] })
  return NextResponse.json({ ready: true, posts: data })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))

  // 1) phone asks where to upload → upload goes straight to storage (no 4.5 MB server limit)
  if (body.action === 'sign') {
    const ext = String(body.ext || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4'
    const path = `mm/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`
    const { data, error } = await svc.storage.from('content-videos').createSignedUploadUrl(path)
    if (error) return NextResponse.json({ error: error.message.includes('not found') ? 'Run SQL 055 first (it makes the video folder).' : error.message }, { status: 500 })
    return NextResponse.json({ path, token: data.token })
  }

  // 2) schedule it
  if (body.action === 'create') {
    const account = body.account
    if (!isAccount(account)) return NextResponse.json({ error: 'Pick an account' }, { status: 400 })
    const kind = String(body.kind || 'reel') as 'reel' | 'feed' | 'story'
    if (!KINDS_FOR[account].includes(kind)) return NextResponse.json({ error: `@${account} only posts ${KINDS_FOR[account].join(' / ')}` }, { status: 400 })
    const path = String(body.path || '')
    if (!path.startsWith('mm/')) return NextResponse.json({ error: 'Upload the photo or video first.' }, { status: 400 })
    const pillar = PILLARS.includes(body.pillar) ? body.pillar : 'workout'
    const keyword = COMMENT_KEYWORDS.includes(body.keyword) ? body.keyword : 'READY'
    const mediaType = body.mediaType === 'image' ? 'image' : 'video'
    if (kind === 'reel' && mediaType !== 'video') return NextResponse.json({ error: 'A reel needs a video.' }, { status: 400 })
    const note = String(body.note || '').trim().slice(0, 500)

    const { data: pub } = svc.storage.from('content-videos').getPublicUrl(path)
    let caption = note, hashtags = ''
    if (kind !== 'story') {
      const w = await writeCaption(note || 'a short fitness or meal tip', pillar, keyword, await voiceText(svc))
      if (w) { caption = w.caption; hashtags = w.hashtags }
    }
    const { data: taken } = await svc.from('scheduled_posts').select('scheduled_at').eq('account', account)
      .in('ig_kind', kind === 'story' ? ['story'] : ['reel', 'feed']).in('status', ['scheduled', 'publishing', 'published'])
      .gte('scheduled_at', new Date().toISOString())
    const asked = body.when ? new Date(body.when) : null
    if (asked && isNaN(asked.getTime())) return NextResponse.json({ error: 'Bad time' }, { status: 400 })
    const when = asked || nextOpenSlot(kind, (taken || []).map((t) => new Date(t.scheduled_at)), new Date())
    const { data, error } = await svc.from('scheduled_posts').insert({
      platform: 'instagram', content_type: kind === 'feed' ? 'post' : kind, caption, hashtags,
      media_url: pub.publicUrl, media_type: mediaType, scheduled_at: when.toISOString(), status: 'scheduled',
      account, ig_kind: kind, pillar, keyword, source_note: note || null,
    }).select('id, scheduled_at, caption').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ post: data })
  }

  if (body.action === 'delete') {
    // An auto story keeps its row (as a draft), or the hourly run would just add it back.
    const { data: kept, error: keepErr } = await svc.from('scheduled_posts').update({ status: 'draft' }).eq('id', String(body.id || '')).eq('status', 'scheduled').eq('source_note', 'auto story').select('id')
    if (keepErr) return NextResponse.json({ error: keepErr.message }, { status: 500 })
    if (kept?.length) return NextResponse.json({ ok: true })
    const { error } = await svc.from('scheduled_posts').delete().eq('id', String(body.id || '')).eq('status', 'scheduled')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'caption') {
    const { error } = await svc.from('scheduled_posts').update({ caption: String(body.caption || '').slice(0, 2200) }).eq('id', String(body.id || '')).eq('status', 'scheduled')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

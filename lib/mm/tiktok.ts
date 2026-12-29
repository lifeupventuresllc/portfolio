// TikTok auto-posting (2026-12-28): every reel that posts to Instagram is
// copied to the connected TikTok account by the hourly machine.
// Official Content Posting API, direct post, FILE_UPLOAD (our videos live on
// Supabase, a domain TikTok can't verify for PULL_FROM_URL).
// Until TikTok audits the app, posts must be private (SELF_ONLY); we try
// public first and fall back automatically, so approval needs no code change.
import { TIKTOK_CONFIG } from '@/lib/social'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>
const API = TIKTOK_CONFIG.apiUrl
export const TT_ACCOUNT = 'tt:lyfeupfitness' // scheduled_posts.account for TikTok copies

export async function ttRefresh(refreshToken: string): Promise<{ access: string; refresh: string; expiresAt: string } | null> {
  const r = await fetch(TIKTOK_CONFIG.tokenUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: TIKTOK_CONFIG.clientKey, client_secret: TIKTOK_CONFIG.clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken }),
  }).then((x) => x.json()).catch(() => null)
  if (!r?.access_token) return null
  return { access: r.access_token, refresh: r.refresh_token || refreshToken, expiresAt: new Date(Date.now() + (r.expires_in || 86400) * 1000).toISOString() }
}

export async function ttUser(token: string): Promise<{ name: string; avatar: string } | null> {
  const r = await fetch(`${API}/user/info/?fields=open_id,display_name,avatar_url`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => x.json()).catch(() => null)
  const u = r?.data?.user
  return u ? { name: u.display_name || '', avatar: u.avatar_url || '' } : null
}

// The active TikTok account, with a fresh token (they last 24 hours).
export async function ttAccount(svc: Svc) {
  const { data: a } = await svc.from('social_accounts').select('*').eq('platform', 'tiktok').eq('active', true).order('connected_at', { ascending: false }).limit(1).maybeSingle()
  if (!a) return null
  if (a.refresh_token && (!a.token_expires_at || Date.parse(a.token_expires_at) - Date.now() < 2 * 3600e3)) {
    const r = await ttRefresh(a.refresh_token)
    if (r) {
      await svc.from('social_accounts').update({ access_token: r.access, refresh_token: r.refresh, token_expires_at: r.expiresAt }).eq('id', a.id)
      return { ...a, access_token: r.access }
    }
  }
  return a
}

async function call(token: string, path: string, body: unknown) {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) })
  return r.json().catch(() => ({ error: { code: 'bad_json', message: `HTTP ${r.status}` } }))
}

export async function ttPublish(token: string, videoUrl: string, caption: string): Promise<{ id: string; privacy: string } | { error: string }> {
  try {
    const info = await call(token, '/post/publish/creator_info/query/', {})
    if (info?.error?.code && info.error.code !== 'ok') return { error: `creator info: ${info.error.message || info.error.code}` }
    const options: string[] = info?.data?.privacy_level_options || []
    const vid = await fetch(videoUrl)
    if (!vid.ok) return { error: `could not read the video (${vid.status})` }
    const bytes = new Uint8Array(await vid.arrayBuffer())
    if (bytes.length > 64 * 1024 * 1024) return { error: 'video over 64 MB' }
    const title = caption.slice(0, 2200)
    let privacy = options.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY'
    const init = async (p: string) => call(token, '/post/publish/video/init/', {
      post_info: { title, privacy_level: p, disable_duet: false, disable_comment: false, disable_stitch: false },
      source_info: { source: 'FILE_UPLOAD', video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 },
    })
    let r = await init(privacy)
    // Not audited yet → TikTok only allows private posts. Fall back.
    if (r?.error?.code && r.error.code !== 'ok' && privacy !== 'SELF_ONLY' && /unaudited|private|privacy/i.test(`${r.error.code} ${r.error.message}`)) {
      privacy = 'SELF_ONLY'; r = await init(privacy)
    }
    if (r?.error?.code && r.error.code !== 'ok') return { error: `${r.error.code}: ${r.error.message || ''}`.slice(0, 400) }
    const { publish_id, upload_url } = r.data || {}
    if (!publish_id || !upload_url) return { error: 'TikTok gave no upload link' }
    const up = await fetch(upload_url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length), 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes })
    if (!up.ok) return { error: `upload failed (${up.status})` }
    // Wait (up to ~90s) for TikTok to finish; if still processing, it finishes on its own.
    for (let i = 0; i < 18; i++) {
      await new Promise((res) => setTimeout(res, 5000))
      const s = await call(token, '/post/publish/status/fetch/', { publish_id })
      const st = s?.data?.status
      if (st === 'PUBLISH_COMPLETE') return { id: String(s.data.publicaly_available_post_id?.[0] || publish_id), privacy }
      if (st === 'FAILED') return { error: `TikTok failed it: ${s.data.fail_reason || 'unknown'}` }
    }
    return { id: publish_id, privacy }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'unknown error' }
  }
}

// Hourly: copy each Instagram reel posted in the last 2 days to TikTok (once),
// then post any waiting copies. Returns a short summary for the cron output.
export async function ttRun(svc: Svc, started: number): Promise<Record<string, unknown>> {
  const acct = await ttAccount(svc)
  if (!acct) return { connected: false }
  // Only reels posted after TikTok was connected (no backlog dump), and at most 2 days back.
  const since = new Date(Math.max(Date.now() - 2 * 864e5, acct.connected_at ? Date.parse(acct.connected_at) : 0)).toISOString()
  const { data: igDone } = await svc.from('scheduled_posts').select('id, caption, hashtags, media_url, media_type, pillar, keyword, published_at').eq('account', 'lyfeupfitness').eq('ig_kind', 'reel').eq('status', 'published').gte('published_at', since)
  const { data: copies } = await svc.from('scheduled_posts').select('batch_id').eq('account', TT_ACCOUNT).gte('created_at', new Date(Date.now() - 4 * 864e5).toISOString())
  const have = new Set((copies || []).map((c) => c.batch_id))
  let added = 0
  for (const p of igDone || []) {
    if (have.has(p.id) || !p.media_url || p.media_type === 'image') continue
    await svc.from('scheduled_posts').insert({ platform: 'tiktok', content_type: 'reel', account: TT_ACCOUNT, ig_kind: 'reel', caption: p.caption || '', hashtags: p.hashtags, media_url: p.media_url, media_type: 'video', pillar: p.pillar, keyword: p.keyword, scheduled_at: p.published_at, status: 'scheduled', batch_id: p.id })
    added++
  }
  await svc.from('scheduled_posts').update({ status: 'failed', error_message: 'Timed out while posting — check TikTok' }).eq('status', 'publishing').eq('account', TT_ACCOUNT).lt('claimed_at', new Date(Date.now() - 20 * 60000).toISOString())
  const { data: due } = await svc.from('scheduled_posts').select('*').eq('account', TT_ACCOUNT).eq('status', 'scheduled').lte('scheduled_at', new Date().toISOString()).order('scheduled_at').limit(2)
  let posted = 0, failed = 0, privacy = ''
  for (const post of due || []) {
    if (Date.now() - started > 200e3) break
    const { data: claimed } = await svc.from('scheduled_posts').update({ status: 'publishing', claimed_at: new Date().toISOString() }).eq('id', post.id).eq('status', 'scheduled').select('id')
    if (!claimed?.length) continue
    const tags = post.hashtags ? String(post.hashtags).split(/\s+/).filter((t: string) => t.startsWith('#')).slice(0, 5).join(' ') : ''
    const r = await ttPublish(acct.access_token, post.media_url, tags ? `${post.caption}\n\n${tags}` : post.caption)
    if ('id' in r) { privacy = r.privacy; posted++; await svc.from('scheduled_posts').update({ status: 'published', published_at: new Date().toISOString(), published_id: r.id, error_message: r.privacy === 'SELF_ONLY' ? 'Posted as private (TikTok has not approved the app yet)' : null }).eq('id', post.id) }
    else { failed++; await svc.from('scheduled_posts').update({ status: 'failed', error_message: r.error.slice(0, 500) }).eq('id', post.id) }
  }
  return { connected: true, added, posted, failed, ...(privacy ? { privacy } : {}) }
}

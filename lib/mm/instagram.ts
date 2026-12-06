// Instagram API with Instagram Login (graph.instagram.com) — lets ONE Meta app
// connect BOTH @lyfeupfitness and @_asaluke without Facebook Pages.
// Needs env INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET (from the Meta app's
// "Instagram" product → "API setup with Instagram login").

const GRAPH = 'https://graph.instagram.com/v21.0'

export const IG_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
].join(',')

export const igConfigured = () => !!(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET)
// Fixed to www: the apex redirects, and Meta needs the exact registered address.
const redirectUri = () => 'https://www.asaluke.io/api/social/callback/ig-login'

export function igLoginUrl(state: string): string {
  const p = new URLSearchParams({ client_id: process.env.INSTAGRAM_APP_ID || '', redirect_uri: redirectUri(), response_type: 'code', scope: IG_SCOPES, state, force_reauth: 'true' })
  return `https://www.instagram.com/oauth/authorize?${p}`
}

export async function igExchangeCode(code: string): Promise<{ token: string; userId: string; username: string; expiresAt: string } | { error: string }> {
  const short = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: process.env.INSTAGRAM_APP_ID || '', client_secret: process.env.INSTAGRAM_APP_SECRET || '', grant_type: 'authorization_code', redirect_uri: redirectUri(), code }),
  }).then((r) => r.json()).then((j) => j?.data?.[0] ?? j).catch((e) => ({ error_message: String(e) }))
  if (!short.access_token) return { error: short.error_message || 'token exchange failed' }
  const long = await fetch(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: process.env.INSTAGRAM_APP_SECRET || '', access_token: short.access_token })}`).then((r) => r.json()).catch(() => ({}))
  const token = long.access_token || short.access_token
  const me = await fetch(`${GRAPH}/me?fields=user_id,username&access_token=${token}`).then((r) => r.json()).catch(() => ({}))
  if (!me.username) return { error: me.error?.message || 'could not read the account name' }
  return { token, userId: String(me.user_id || short.user_id), username: String(me.username).toLowerCase(), expiresAt: new Date(Date.now() + (long.expires_in || 3600) * 1000).toISOString() }
}

export async function igRefresh(token: string): Promise<{ token: string; expiresAt: string } | null> {
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${token}`).then((x) => x.json()).catch(() => ({}))
  return r.access_token ? { token: r.access_token, expiresAt: new Date(Date.now() + (r.expires_in || 0) * 1000).toISOString() } : null
}

export type IgKind = 'reel' | 'story' | 'feed'
const isVideo = (url: string, mediaType?: string | null) => mediaType === 'video' || /\.(mp4|mov|m4v|webm)(\?|$)/i.test(url)

// Create container → wait until ready → publish. Stories take no caption.
export async function igPublish(opts: { token: string; userId: string; kind: IgKind; mediaUrl: string; mediaType?: string | null; caption?: string }): Promise<{ id: string } | { error: string }> {
  const video = isVideo(opts.mediaUrl, opts.mediaType)
  const body: Record<string, string> = { access_token: opts.token }
  if (opts.kind === 'story') { body.media_type = 'STORIES'; body[video ? 'video_url' : 'image_url'] = opts.mediaUrl }
  else if (opts.kind === 'reel' || video) { body.media_type = 'REELS'; body.video_url = opts.mediaUrl; if (opts.caption) body.caption = opts.caption }
  else { body.image_url = opts.mediaUrl; if (opts.caption) body.caption = opts.caption }

  try {
    const c = await fetch(`${GRAPH}/${opts.userId}/media`, { method: 'POST', body: new URLSearchParams(body) }).then((r) => r.json())
    if (!c.id) return { error: c.error?.message || 'could not create the post' }
    for (let i = 0; i < 24; i++) {
      const st = await fetch(`${GRAPH}/${c.id}?fields=status_code&access_token=${opts.token}`).then((r) => r.json()).catch(() => ({}))
      if (st.status_code === 'FINISHED') break
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') return { error: `Instagram could not process the media (${st.status_code})` }
      await new Promise((r) => setTimeout(r, 5000))
    }
    const p = await fetch(`${GRAPH}/${opts.userId}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: c.id, access_token: opts.token }) }).then((r) => r.json())
    return p.id ? { id: p.id } : { error: p.error?.message || 'publish failed' }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'publish failed' }
  }
}

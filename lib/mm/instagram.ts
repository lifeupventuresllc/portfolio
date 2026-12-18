// Instagram API through Facebook Login for Business ("Unified login") — new Meta apps
// can no longer use plain Instagram Login. One login can hand over BOTH
// @lyfeupfitness and @_asaluke (each linked to a Facebook Page in the portfolio).
// Needs env INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET (Meta app "Lyfe Up Content" →
// App settings → Basic) and optional INSTAGRAM_CONFIG_ID (the login configuration).
// The configuration hands out system-user tokens that never expire.

export const GRAPH = 'https://graph.facebook.com/v21.0'
const CONFIG_ID = () => process.env.INSTAGRAM_CONFIG_ID || '1500283308728033'

export const igConfigured = () => !!(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET)
// Fixed to www: the apex redirects, and Meta needs the exact registered address.
const redirectUri = () => 'https://www.asaluke.io/api/social/callback/ig-login'

export function igLoginUrl(state: string): string {
  const p = new URLSearchParams({ client_id: process.env.INSTAGRAM_APP_ID || '', config_id: CONFIG_ID(), redirect_uri: redirectUri(), response_type: 'code', override_default_response_type: 'true', state })
  return `https://www.facebook.com/v21.0/dialog/oauth?${p}`
}

export type IgConnected = { token: string; userId: string; username: string; pageId: string | null; expiresAt: string | null }

const getJson = (url: string) => fetch(url).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }))

export async function igExchangeCode(code: string): Promise<{ accounts: IgConnected[] } | { error: string }> {
  const id = process.env.INSTAGRAM_APP_ID || '', secret = process.env.INSTAGRAM_APP_SECRET || ''
  const tok = await getJson(`${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: redirectUri(), code })}`)
  if (!tok.access_token) return { error: tok.error?.message || 'token exchange failed' }
  const userToken: string = tok.access_token
  const expiresAt = tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000).toISOString() : null
  const accounts: IgConnected[] = []

  // 1) Pages she granted, each with its linked Instagram account + a Page token (needed for DMs).
  const pages = await getJson(`${GRAPH}/me/accounts?fields=id,access_token,instagram_business_account{id,username}&limit=50&access_token=${userToken}`)
  for (const pg of pages.data || []) {
    const ig = pg.instagram_business_account
    if (ig?.id && ig.username) accounts.push({ token: pg.access_token || userToken, userId: String(ig.id), username: String(ig.username).toLowerCase(), pageId: String(pg.id), expiresAt })
  }
  // 2) Instagram accounts granted directly (the token's granted targets).
  const dbg = !accounts.length ? await getJson(`${GRAPH}/debug_token?input_token=${userToken}&access_token=${id}|${secret}`) : null
  const ids = new Set<string>()
  for (const g of dbg?.data?.granular_scopes || []) if (String(g.scope).startsWith('instagram_')) for (const t of g.target_ids || []) ids.add(String(t))
  // 3) Instagram accounts of the businesses this login belongs to.
  const biz = !accounts.length && !ids.size ? await getJson(`${GRAPH}/me/businesses?fields=instagram_accounts{id,username},owned_instagram_accounts{id,username}&access_token=${userToken}`) : null
  for (const b of biz?.data || []) for (const list of [b.instagram_accounts?.data, b.owned_instagram_accounts?.data]) for (const ig of list || []) if (ig?.id) ids.add(String(ig.id))
  // 4) Known accounts (env INSTAGRAM_ACCOUNT_IDS, comma list) — the login grants "all assets" without naming them.
  for (const k of (process.env.INSTAGRAM_ACCOUNT_IDS || '').split(',').map((x) => x.trim()).filter(Boolean)) ids.add(k)
  const lookups: string[] = []
  for (const igId of Array.from(ids)) {
    const me = await getJson(`${GRAPH}/${igId}?fields=id,username&access_token=${userToken}`)
    if (!me.username) lookups.push(`${igId}:${me.error?.message?.slice(0, 80) || 'no username'}`)
    if (me.username && !accounts.some((a) => a.userId === String(me.id))) accounts.push({ token: userToken, userId: String(me.id), username: String(me.username).toLowerCase(), pageId: null, expiresAt })
  }
  if (accounts.length) return { accounts }
  // Nothing found: say what Meta answered (no tokens) so the next fix is quick.
  const note = (j: { data?: unknown[]; error?: { message?: string } } | null) => (j ? (j.error?.message ? `err:${j.error.message.slice(0, 60)}` : `${(j.data || []).length}`) : '-')
  const scopes = (dbg?.data?.granular_scopes || []).map((g: { scope: string; target_ids?: string[] }) => `${g.scope}:${(g.target_ids || []).length}`).join(',')
  return { error: `no Instagram account found (pages ${note(pages)}; scopes ${scopes || note(dbg && { error: dbg.error })}; biz ${note(biz)}; ids ${ids.size} ${lookups.join(' | ')})` }
}

// System-user tokens never expire; nothing to refresh (kept so callers stay simple).
export async function igRefresh(token: string): Promise<{ token: string; expiresAt: string } | null> {
  void token
  return null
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

// Posting to the other apps through Buffer (2026-12-30). Instagram posts through
// our own machine; Buffer (already approved by TikTok) posts everywhere else.
// Hourly: each reel that went out on Instagram is sent once to every Buffer channel below.
// Docs: https://developers.buffer.com. Key: BUFFER_API_KEY (scopes: account:read,
// posts:read, posts:write, assets:read, assets:write). No key = this does nothing.
import { facebookStory } from './stories'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>

const API = 'https://api.buffer.com'
const UPLOADS = 'https://uploads.buffer.com/uploads/url'
// scheduled_posts.account for Buffer posts is "bf:<app>". Instagram is left out on purpose (it would post twice).
const APPS = { facebook: 'Facebook', youtube: 'YouTube', tiktok: 'TikTok' } as const
export type BufferApp = keyof typeof APPS
type Channel = { id: string; name: string; service: BufferApp; org: string }
type Reel = { id: string; caption: string | null; hashtags: string | null; media_url: string | null; pillar: string | null; keyword: string | null; published_at: string | null }
type Kind = 'reel' | 'story'

const key = () => (process.env.BUFFER_API_KEY || '').trim()
export const bufferReady = () => !!key()
const isApp = (s: string): s is BufferApp => s in APPS

// Plain name of the app a post went to, for the admin pages.
export function appName(account: string | null): string {
  const app = account?.startsWith('bf:') ? account.slice(3) : account?.startsWith('tt:') ? 'tiktok' : ''
  return isApp(app) ? APPS[app] : 'Instagram'
}

async function gql<T>(query: string, variables?: unknown): Promise<T> {
  const r = await fetch(API, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20e3),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key()}` }, body: JSON.stringify({ query, variables }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j?.data || j.errors?.length) throw new Error(`Buffer: ${j?.errors?.[0]?.message || `HTTP ${r.status}`}`)
  return j.data as T
}

// The list of connected apps, kept for 6 hours: the free plan only allows so many questions a month.
const LIST = 'research/buffer-channels.json'
async function knownChannels(svc: Svc): Promise<Channel[]> {
  const { data } = await svc.storage.from('content-videos').download(LIST).catch(() => ({ data: null }))
  const old = data ? await data.text().then((t) => JSON.parse(t) as { at: number; list: Channel[] }).catch(() => null) : null
  if (old && Date.now() - old.at < 6 * 3600e3) return old.list
  return refreshChannels(svc)
}
export async function refreshChannels(svc: Svc): Promise<Channel[]> {
  const list = await bufferChannels()
  await svc.storage.from('content-videos').upload(LIST, new Blob([JSON.stringify({ at: Date.now(), list })], { type: 'application/json' }), { upsert: true, contentType: 'application/json' })
  return list
}

export async function bufferChannels(): Promise<Channel[]> {
  const a = await gql<{ account: { organizations: { id: string }[] } }>('query { account { organizations { id } } }')
  const out: Channel[] = []
  for (const org of a.account.organizations) {
    const c = await gql<{ channels: { id: string; name: string; service: string }[] }>('query C($input: ChannelsInput!) { channels(input: $input) { id name service } }', { input: { organizationId: org.id } })
    for (const ch of c.channels) if (isApp(ch.service)) out.push({ ...ch, service: ch.service, org: org.id })
  }
  return out
}

// "Comment READY" only gets an answer on Instagram, so everywhere else she gets the address.
export function captionFor(reel: Pick<Reel, 'caption' | 'hashtags'>): string {
  const cta = 'Get the app at asaluke.io'
  let text = (reel.caption || '').replace(/[^.!?\n]*\bcomment\s+["“]?(READY|MEALS|WORKOUT)\b[^\n]*/gi, '').replace(/[<>]/g, '').replace(/\n{3,}/g, '\n\n').trim()
  if (!/asaluke\.io/i.test(text)) text = `${text}\n\n${cta}`.trim()
  const tags = (reel.hashtags || '').split(/\s+/).filter((t) => t.startsWith('#')).slice(0, 5).join(' ')
  return (tags ? `${text}\n\n${tags}` : text).slice(0, 2200)
}

export function titleFor(caption: string): string {
  const line = caption.split('\n').find((l) => l.trim())?.trim() || 'Lyfe Up Fitness'
  return line.length <= 100 ? line : `${line.slice(0, 96).replace(/\s+\S*$/, '')}...`
}

// The videos are made with AI (Higgsfield) and promote our own app: YouTube and TikTok both ask us to say so.
export function metadataFor(app: BufferApp, caption: string) {
  if (app === 'facebook') return { facebook: { type: 'reel' } }
  if (app === 'youtube') return { youtube: { title: titleFor(caption), categoryId: '26', privacy: 'public', madeForKids: false, isAiGenerated: true } }
  return { tiktok: { isAiGenerated: true, isBrandOrganic: true } }
}

async function upload(url: string, org: string, filename: string): Promise<string> {
  const r = await fetch(UPLOADS, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(60e3),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key()}`, Prefer: 'wait=45' },
    body: JSON.stringify({ url, metadata: { filename, organizationId: org } }),
  })
  const a = await r.json().catch(() => null)
  if (!r.ok || !a?.id) throw new Error(`Buffer could not take the file: ${a?.message || a?.error || `HTTP ${r.status}`}`)
  let status: string = a.status
  for (let i = 0, wait = 5e3; status === 'processing' && i < 4; i++, wait *= 2) {
    await new Promise((res) => setTimeout(res, wait))
    const q = await gql<{ assets: { edges: { node: { status: string } }[] } }>('query A($input: AssetsInput!) { assets(input: $input) { edges { node { id status } } } }', { input: { organizationId: org, ids: [a.id] } })
    status = q.assets.edges[0]?.node.status || status
  }
  if (status !== 'ready') throw new Error(`Buffer could not get the file ready (${status})`)
  return a.id
}

// Sends one reel or story to one channel. The row is written first, so a crash can never post it twice.
async function send(svc: Svc, ch: Channel, reel: Reel, assetId: () => Promise<string>, kind: Kind = 'reel'): Promise<string | null> {
  const story = kind === 'story'
  const text = story ? '' : captionFor(reel) // stories carry their words in the picture
  const { data: row, error } = await svc.from('scheduled_posts').insert({
    platform: ch.service === 'tiktok' ? 'tiktok' : 'both', content_type: kind, account: `bf:${ch.service}`, ig_kind: kind, caption: text, media_url: reel.media_url, media_type: story ? 'image' : 'video',
    pillar: reel.pillar, keyword: reel.keyword, scheduled_at: new Date().toISOString(), status: 'publishing', claimed_at: new Date().toISOString(), batch_id: reel.id,
  }).select('id').single()
  if (error || !row) return error?.message || 'could not save the post'
  try {
    const r = await gql<{ createPost: { post?: { id: string }; message?: string } }>(
      'mutation P($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }',
      { input: { text, channelId: ch.id, schedulingType: 'automatic', mode: 'customScheduled', dueAt: new Date(Date.now() + 2 * 60e3).toISOString(), assets: [story ? { image: { id: await assetId() } } : { video: { id: await assetId() } }], metadata: story ? { facebook: { type: 'story' } } : metadataFor(ch.service, text) } },
    )
    if (!r.createPost.post) throw new Error(`Buffer: ${r.createPost.message || 'did not take the post'}`)
    // claimed_at empty = Buffer has it; the next run asks Buffer how it went.
    await svc.from('scheduled_posts').update({ published_id: r.createPost.post.id, claimed_at: null }).eq('id', row.id)
    return null
  } catch (e) {
    const msg = (e instanceof Error ? e.message : 'unknown error').slice(0, 500)
    await svc.from('scheduled_posts').update({ status: 'failed', error_message: msg }).eq('id', row.id)
    return msg
  }
}

// Ask Buffer what happened to the posts it was given.
export async function bufferCheck(svc: Svc): Promise<void> {
  const { data: open } = await svc.from('scheduled_posts').select('id, published_id').like('account', 'bf:%').eq('status', 'publishing').not('published_id', 'is', null).limit(20)
  for (const o of open || []) {
    const { post } = await gql<{ post: { status: string; sentAt: string | null; error: { message: string } | null } }>('query G($input: PostInput!) { post(input: $input) { id status sentAt error { message } } }', { input: { id: o.published_id } })
    if (post.status === 'sent') await svc.from('scheduled_posts').update({ status: 'published', published_at: post.sentAt || new Date().toISOString(), error_message: null }).eq('id', o.id)
    else if (post.status === 'error') await svc.from('scheduled_posts').update({ status: 'failed', error_message: (post.error?.message || 'Buffer could not post it').slice(0, 500) }).eq('id', o.id)
  }
}

const REEL = 'id, caption, hashtags, media_url, pillar, keyword, published_at'
const reels = (svc: Svc) => svc.from('scheduled_posts').select(REEL).eq('account', 'lyfeupfitness').eq('ig_kind', 'reel').eq('status', 'published').neq('media_type', 'image').not('media_url', 'is', null).order('published_at', { ascending: false })

// One upload per account is shared by all its channels.
function uploader(url: string, filename = 'lyfe-up.mp4') {
  const byOrg = new Map<string, Promise<string>>()
  return (org: string) => () => { if (!byOrg.has(org)) byOrg.set(org, upload(url, org, filename)); return byOrg.get(org)! }
}

// Hourly. Only the newest reel from the last 12 hours, so connecting a new app never dumps old posts.
export async function bufferRun(svc: Svc): Promise<{ apps: string[]; sent: number; errors: string[] }> {
  const channels = await knownChannels(svc)
  const errors: string[] = []
  await bufferCheck(svc).catch((e) => errors.push(String(e).slice(0, 200)))
  const { data: latest } = await reels(svc).gte('published_at', new Date(Date.now() - 12 * 3600e3).toISOString()).limit(1)
  const reel = latest?.[0] as Reel | undefined
  let sent = 0
  if (reel) {
    const { data: done, error } = await svc.from('scheduled_posts').select('account').eq('batch_id', reel.id).like('account', 'bf:%')
    if (error) throw new Error(error.message) // not sure what already went out: send nothing
    const have = new Set((done || []).map((d) => d.account))
    const asset = uploader(reel.media_url!)
    for (const ch of channels) {
      if (have.has(`bf:${ch.service}`)) continue
      have.add(`bf:${ch.service}`)
      const err = await send(svc, ch, reel, asset(ch.org))
      if (err) errors.push(`${APPS[ch.service]}: ${err}`.slice(0, 200)); else sent++
    }
  }
  // Stories: Facebook is the only other app that takes them automatically. Newest one from the last 3 hours, once.
  const fb = channels.find((c) => c.service === 'facebook')
  if (fb && process.env.MM_STORIES !== 'off') {
    const { data: st } = await svc.from('scheduled_posts').select(REEL).eq('account', 'lyfeupfitness').eq('ig_kind', 'story').eq('status', 'published').eq('source_note', 'auto story').gte('published_at', new Date(Date.now() - 3 * 3600e3).toISOString()).order('published_at', { ascending: false }).limit(1)
    const story = st?.[0] as Reel | undefined
    if (story?.media_url) {
      const { data: done, error } = await svc.from('scheduled_posts').select('id').eq('batch_id', story.id).eq('account', 'bf:facebook').limit(1)
      if (error) throw new Error(error.message)
      if (!done?.length) {
        const url = facebookStory(story.media_url)
        const err = await send(svc, fb, { ...story, media_url: url }, uploader(url, 'lyfe-up-story.jpg')(fb.org), 'story')
        if (err) errors.push(`Facebook story: ${err}`.slice(0, 200)); else sent++
      }
    }
  }
  return { apps: channels.map((c) => c.service), sent, errors }
}

// "Post latest reel now" on /admin/machine: one app, right away.
export async function bufferTest(svc: Svc, app: string): Promise<string | null> {
  const ch = (await bufferChannels()).find((c) => c.service === app)
  if (!ch) return 'That app is not connected in Buffer.'
  const { data } = await reels(svc).limit(1)
  const reel = data?.[0] as Reel | undefined
  if (!reel) return 'No Instagram reel to send yet.'
  return send(svc, ch, reel, uploader(reel.media_url!)(ch.org))
}

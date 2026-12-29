// Research tool (2026-12-24, free step 3). Reads the top posts on Asa's niche
// hashtags through the official Instagram API (hashtag search on the connected
// @lyfeupfitness account), finds what they TALK ABOUT (the problem, the need,
// the angle), and writes NEW video ideas our own way — never copies anyone's
// video or caption. Each idea fits Tier 1: film one video, cut it into 3 clips.
// Saved as one JSON file in the content-videos bucket (research/latest.json),
// so no migration. Runs every Monday from the hourly machine run, or on "Run now".
import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'
import { GRAPH } from './instagram'
import { humanize, voiceText } from './voice'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>

// Instagram allows 30 different hashtags per account per 7 days: keep this short.
export const HASHTAGS = ['blackwomenweightloss', 'blackgirlfitness', 'weightlossjourney', 'blackwomenfitness', 'mealprepforweightloss', 'momweightloss']
const FILE = 'research/latest.json'

export type TopPost = { tag: string; caption: string; likes: number; comments: number; type: string; link: string; score: number }
export type Theme = { topic: string; need: string; angle: string; posts: number }
export type Idea = { title: string; hook: string; film: string; clips: string[]; caption: string; higgsfield: string }
export type Research = { ranAt: string; hashtags: string[]; posts: TopPost[]; themes: Theme[]; ideas: Idea[]; notes: string[] }

async function topFor(tag: string, token: string, userId: string): Promise<{ posts: TopPost[]; error?: string }> {
  const s = await fetch(`${GRAPH}/ig_hashtag_search?user_id=${userId}&q=${encodeURIComponent(tag)}&access_token=${token}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
  const id = s?.data?.[0]?.id
  if (!id) return { posts: [], error: s?.error?.message || 'not found' }
  const m = await fetch(`${GRAPH}/${id}/top_media?user_id=${userId}&fields=caption,like_count,comments_count,media_type,permalink&limit=25&access_token=${token}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
  if (!m?.data) return { posts: [], error: m?.error?.message || 'no posts' }
  return {
    posts: (m.data as { caption?: string; like_count?: number; comments_count?: number; media_type?: string; permalink?: string }[])
      .filter((p) => p.caption)
      .map((p) => ({ tag, caption: String(p.caption).slice(0, 700), likes: p.like_count || 0, comments: p.comments_count || 0, type: p.media_type || '', link: p.permalink || '', score: (p.like_count || 0) + 3 * (p.comments_count || 0) })),
  }
}

const TOOL = {
  name: 'research_report',
  description: 'Report what the top niche posts talk about and write new video ideas.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      themes: {
        type: 'array', description: '4-6 themes, most common first.',
        items: { type: 'object', additionalProperties: false, required: ['topic', 'need', 'angle', 'posts'], properties: {
          topic: { type: 'string', description: 'What the posts talk about, in plain words (under 8 words).' },
          need: { type: 'string', description: 'The real problem or need of the woman watching, one short sentence.' },
          angle: { type: 'string', description: 'How the creators frame it (hook style, emotion), one short sentence.' },
          posts: { type: 'number', description: 'Roughly how many of the posts touch this theme.' },
        } },
      },
      ideas: {
        type: 'array', description: 'Exactly 5 NEW video ideas for Lyfe Up Fitness, each built on one theme.',
        items: { type: 'object', additionalProperties: false, required: ['title', 'hook', 'film', 'clips', 'caption', 'higgsfield'], properties: {
          title: { type: 'string', description: 'Short working title.' },
          hook: { type: 'string', description: 'The first line she hears or reads. Honest, scroll-stopping, under 12 words.' },
          film: { type: 'string', description: 'The one video to film (or make in Higgsfield): the woman, the place, her struggle, the moment the app helps. 2-3 sentences.' },
          clips: { type: 'array', items: { type: 'string' }, description: 'Exactly 3 short clips cut from that one video, each one line: what the clip shows and its hook.' },
          caption: { type: 'string', description: 'Instagram caption: hook, 2 short sentences of value, then "Comment READY and I\'ll send you the app."' },
          higgsfield: { type: 'string', description: 'A ready-to-paste Higgsfield (Seedance, 9:16, 18s) prompt following the style rules.' },
        } },
      },
    },
    required: ['themes', 'ideas'],
  },
}

const SYSTEM =
  'You are the content researcher for Lyfe Up Fitness, a wellness app ($10.99 a month) for African American women who put everyone else first and want to lose their first 5-10 pounds: workouts done for her, meals that fit her budget and calories, one tap. ' +
  'You read captions of the top posts on niche hashtags and find what they TALK ABOUT: the problem, the need and the angle. Then you write NEW ideas our own way. Never copy a creator, a caption or a video; use topics only. Never invent results, numbers, testimonials or weight-loss timelines, not even in a clip hook (no "ten pounds in"). No medical advice. ' +
  'Asa films or makes ONE video a day and cuts it into 3 clips, so every idea is one video with three clips. ' +
  'Video style (for the Higgsfield prompt): documentary realism, not a polished ad; real lived-in places; all on-screen people are African American women, fully dressed for the scene; THE WOMAN AND HER DAILY STRUGGLE ARE THE STAR, the app shows only 2-3 seconds on her phone as the answer; underplayed acting, feeling in her eyes; casual overlapping dialogue recorded live in the room (never studio-clean); 8-10 cuts of 1.5-2.5s; open on the emotional peak, hard cut back to the struggle, phone insert, relief; last 2 seconds a quiet end card "Lyfe Up Fitness" + "asaluke.io". Vertical 9:16, 18 seconds.'

async function analyze(posts: TopPost[], voice: string): Promise<{ themes: Theme[]; ideas: Idea[] } | null> {
  if (!anthropicConfigured() || !posts.length) return null
  const client = new Anthropic()
  const list = posts.map((p, i) => `${i + 1}. [#${p.tag} · ${p.likes} likes · ${p.comments} comments] ${p.caption.replace(/\s+/g, ' ')}`).join('\n')
  for (const model of ['claude-sonnet-5-5', 'claude-haiku-5-5']) {
    try {
      const msg = await client.messages.create({
        model, max_tokens: 6000, system: `${SYSTEM}\n\nWrite hooks, clips and captions in Asa's voice:\n${voice}`, tools: [TOOL], tool_choice: { type: 'tool', name: 'research_report' },
        messages: [{ role: 'user', content: `Top posts this week (captions only):\n${list}` }],
      })
      const b = msg.content.find((x) => x.type === 'tool_use')
      if (b && b.type === 'tool_use') {
        const o = b.input as { themes?: Theme[]; ideas?: Idea[] }
        const h = (t: string) => humanize(String(t || ''))
        return { themes: o.themes || [], ideas: (o.ideas || []).slice(0, 5).map((d) => ({ ...d, hook: h(d.hook), film: h(d.film), caption: h(d.caption), clips: (d.clips || []).map(h) })) }
      }
    } catch { /* try next model */ }
  }
  return null
}

export async function readResearch(svc: Svc): Promise<Research | null> {
  const { data } = await svc.storage.from('content-videos').download(FILE).catch(() => ({ data: null }))
  if (!data) return null
  try { return JSON.parse(await data.text()) as Research } catch { return null }
}

// Until Meta approves 'Instagram Public Content Access' (App Review), hashtag
// search is blocked, so captions can also be pasted in (blank line between posts)
// — by Asa, or read from Instagram in Chrome.
export function postsFromPaste(text: string): TopPost[] {
  return text.split(/\n\s*\n/).map((b) => b.trim()).filter((b) => b.length > 20).slice(0, 40)
    .map((b) => ({ tag: 'pasted', caption: b.slice(0, 700), likes: 0, comments: 0, type: 'VIDEO', link: '', score: 0 }))
}

export async function runResearch(svc: Svc, pasted?: string): Promise<Research | { error: string }> {
  if (pasted && pasted.trim()) {
    const posts = postsFromPaste(pasted)
    if (!posts.length) return { error: 'Paste at least one caption (a blank line between posts).' }
    const a = await analyze(posts, await voiceText(svc))
    if (!a) return { error: 'The idea writer did not answer. Try again.' }
    const out: Research = { ranAt: new Date().toISOString(), hashtags: ['pasted captions'], posts: posts.slice(0, 15), themes: a.themes, ideas: a.ideas, notes: [] }
    const { error } = await svc.storage.from('content-videos').upload(FILE, new Blob([JSON.stringify(out)], { type: 'application/json' }), { upsert: true, contentType: 'application/json' })
    return error ? { error: `Could not save: ${error.message}` } : out
  }
  const { data: acct } = await svc.from('social_accounts').select('access_token, ig_user_id, handle')
    .eq('platform', 'instagram').eq('active', true).eq('api', 'instagram').eq('handle', 'lyfeupfitness').maybeSingle()
  if (!acct?.access_token || !acct.ig_user_id) return { error: 'Connect @lyfeupfitness first.' }
  const notes: string[] = []
  const all: TopPost[] = []
  for (const tag of HASHTAGS) {
    const r = await topFor(tag, acct.access_token, String(acct.ig_user_id))
    if (r.error) notes.push(`#${tag}: ${r.error}`)
    all.push(...r.posts)
  }
  if (!all.length) return { error: notes.some((n) => n.includes('Public Content Access')) ? 'Instagram needs Meta to review our app before it can read hashtags. For now, paste captions from top posts below.' : `Instagram gave no posts. ${notes.join(' · ')}`.slice(0, 400) }
  // Videos first, best engagement first, one copy of each post.
  const seen = new Set<string>()
  const posts = all.sort((a, b) => (Number(b.type !== 'IMAGE') - Number(a.type !== 'IMAGE')) || b.score - a.score)
    .filter((p) => (seen.has(p.link) ? false : (seen.add(p.link), true))).slice(0, 40)
  const a = await analyze(posts, await voiceText(svc))
  if (!a) return { error: 'Found posts but the idea writer did not answer. Try again.' }
  const out: Research = { ranAt: new Date().toISOString(), hashtags: HASHTAGS, posts: posts.slice(0, 15), themes: a.themes, ideas: a.ideas, notes }
  const { error } = await svc.storage.from('content-videos').upload(FILE, new Blob([JSON.stringify(out)], { type: 'application/json' }), { upsert: true, contentType: 'application/json' })
  if (error) return { error: `Could not save: ${error.message}` }
  return out
}

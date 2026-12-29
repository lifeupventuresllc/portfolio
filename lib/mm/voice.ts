// Writing skills (2026-12-24, free step 4), adapted from the MIT-licensed
// "instagram-agent-skill" pack (voice.md + ig-caption + ig-human ideas):
//  1) Asa's voice profile, built from his own Instagram captions, editable on
//     the Research tab. Every caption and research idea reads it.
//  2) The humanizer: strips the AI tells (invisible characters, em dashes,
//     curly quotes, stock AI words) before anything is saved or posted.
// Stored as research/voice.json in the content-videos bucket (no migration).
import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'
import { GRAPH } from './instagram'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>
const FILE = 'research/voice.json'

export type Voice = { text: string; builtAt: string; from: number }

// Used until a voice is built: what we already know Asa sounds like.
export const DEFAULT_VOICE = [
  'Who: Asa, a male wellness coach behind Lyfe Up Fitness, talking to African American women who put everyone else first and want to lose their first 5-10 pounds.',
  'Sounds like: warm, real, a friend who gets it. Short sentences. Talks about the daily struggle (the 6 PM "what are we eating" moment, skipping lunch for everyone else) before the app.',
  'Words used: "small daily wins", "no guessing", "one tap", "fits your plan and your budget", "women who put everyone else first", 💛.',
  'Never: pushy sales talk, diet-culture shame, "journey", "transform", "game-changer", made-up results or numbers.',
  'Positions: you do not need a strict diet, you need dinner handled; rest still counts; it is a too-many-decisions problem, not a willpower problem.',
  'Ask: "Comment READY and I\'ll send you the app." Price only as "$10.99 a month. Less than a water bottle a day."',
].join('\n')

export async function getVoice(svc: Svc): Promise<Voice | null> {
  const { data } = await svc.storage.from('content-videos').download(FILE).catch(() => ({ data: null }))
  if (!data) return null
  try { return JSON.parse(await data.text()) as Voice } catch { return null }
}

export async function voiceText(svc: Svc): Promise<string> {
  return (await getVoice(svc).catch(() => null))?.text || DEFAULT_VOICE
}

export async function saveVoice(svc: Svc, text: string, from = 0): Promise<Voice | { error: string }> {
  const v: Voice = { text: humanize(text).slice(0, 4000), builtAt: new Date().toISOString(), from }
  const { error } = await svc.storage.from('content-videos').upload(FILE, new Blob([JSON.stringify(v)], { type: 'application/json' }), { upsert: true, contentType: 'application/json' })
  return error ? { error: error.message } : v
}

// Reads his own recent captions (official API, his own account) plus the
// captions already queued by hand, and writes the voice profile.
export async function buildVoice(svc: Svc): Promise<Voice | { error: string }> {
  const captions: string[] = []
  const { data: acct } = await svc.from('social_accounts').select('access_token, ig_user_id').eq('platform', 'instagram').eq('active', true).eq('api', 'instagram').eq('handle', 'lyfeupfitness').maybeSingle()
  if (acct?.access_token && acct.ig_user_id) {
    const m = await fetch(`${GRAPH}/${acct.ig_user_id}/media?fields=caption&limit=40&access_token=${acct.access_token}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
    for (const p of m?.data || []) if (p.caption) captions.push(String(p.caption))
  }
  const { data: queued } = await svc.from('scheduled_posts').select('caption').eq('account', 'lyfeupfitness').not('caption', 'is', null).order('created_at', { ascending: true }).limit(20)
  for (const q of queued || []) if (q.caption && !captions.includes(q.caption)) captions.push(q.caption)
  if (!captions.length) return { error: 'No captions found yet.' }
  if (!anthropicConfigured()) return { error: 'No Claude key.' }
  const client = new Anthropic()
  const list = captions.slice(0, 40).map((c, i) => `${i + 1}. ${c.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n')
  for (const model of ['claude-sonnet-5-5', 'claude-haiku-5-5']) {
    try {
      const msg = await client.messages.create({
        model, max_tokens: 1500,
        system: 'You write a short voice profile for an Instagram account so future captions sound like the owner. Use ONLY what the captions show; do not invent facts, results or numbers. Plain words. Under 220 words, as short labeled lines: Who, Talking to, Sounds like, Words used, Never says, Positions (2-4 beliefs), Emoji, The ask. Keep the price line exactly "$10.99 a month. Less than a water bottle a day." if price comes up.',
        messages: [{ role: 'user', content: `Background: ${DEFAULT_VOICE}\n\nHis captions:\n${list}` }],
      })
      const t = msg.content.find((b) => b.type === 'text')
      if (t && t.type === 'text' && t.text.trim()) return saveVoice(svc, t.text.trim(), captions.length)
    } catch { /* try next model */ }
  }
  return { error: 'The writer did not answer. Try again.' }
}

// ---- the humanizer ----
const SWAPS: [RegExp, string][] = [
  [/[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD]/g, ''], // invisible characters
  [/[\u00A0\u202F\u2009]/g, ' '],
  [/\s*\u2014\s*/g, ', '], // em dash
  [/\u2013/g, '-'],
  [/[\u2018\u2019]/g, "'"],
  [/[\u201C\u201D]/g, '"'],
  [/\u2026/g, '...'],
  [/\b(delve|delving) into\b/gi, 'look at'],
  [/\bgame[- ]changer\b/gi, 'big help'],
  [/\b(elevate|supercharge|unlock) your\b/gi, 'help your'],
  [/\bembark on\b/gi, 'start'],
  [/\bin today's (fast-paced )?world,?\s*/gi, ''],
  [/\bseamless(ly)?\b/gi, 'easy'],
  [/\bleverage\b/gi, 'use'],
  [/\bjourney\b/gi, 'path'],
  [/\btransformative\b/gi, 'real'],
]
export function humanize(text: string): string {
  let t = text
  for (const [re, to] of SWAPS) t = t.replace(re, to)
  return t.replace(/ ,/g, ',').replace(/,\s*,/g, ',').replace(/[ \t]{2,}/g, ' ').trim()
}

// Instagram caps hashtags at 5 per post (since Dec 18, 2025). Keep at most 5.
export function capHashtags(tags: string): string {
  return tags.split(/\s+/).filter((t) => t.startsWith('#')).slice(0, 5).join(' ')
}

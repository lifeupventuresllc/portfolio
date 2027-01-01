import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'
import type { Account } from './messages'
import { capHashtags, humanize, voiceText } from './voice'

// Content plan per account (Asa, 2026-12-05):
//   @lyfeupfitness → reels/feed + stories
//   @_asaluke      → stories only
export const KINDS_FOR: Record<Account, ('reel' | 'feed' | 'story')[]> = {
  lyfeupfitness: ['reel', 'feed', 'story'],
  _asaluke: ['story'],
}

// Posting times, Los Angeles time.
export const STORY_SLOTS = ['05:00', '09:00', '15:00', '18:00'] // 8 AM, noon, 6 PM, 9 PM Eastern
const SLOTS: Record<'reel' | 'feed' | 'story', string[]> = {
  reel: ['11:30', '17:30'],
  feed: ['11:30', '17:30'],
  story: STORY_SLOTS,
}

export const PILLARS = ['workout', 'meal', 'myth', 'result', 'bts'] as const
export const PILLAR_LABEL: Record<string, string> = { workout: 'Quick workout', meal: 'Budget meal', myth: 'Diet-culture myth / mindset', result: 'Member result (real, with permission)', bts: 'Behind the scenes of the app' }

// UTC instant for a wall-clock time in Los Angeles on a given LA date (YYYY-MM-DD).
export function laToUtc(day: string, hhmm: string): Date {
  const wall = Date.parse(`${day}T${hhmm}:00Z`)
  const offsetAt = (d: Date) => new Date(d.toLocaleString('en-US', { timeZone: 'UTC' })).getTime() - new Date(d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })).getTime()
  let t = wall + offsetAt(new Date(wall))
  t = wall + offsetAt(new Date(t)) // second pass: right on days the clocks change
  return new Date(t)
}

const laDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })

// Next open slot for this account+kind that isn't already taken. Reels/feed share one slot a day.
export function nextOpenSlot(kind: 'reel' | 'feed' | 'story', taken: Date[], now: Date): Date {
  const takenSet = new Set(taken.map((d) => Math.round(d.getTime() / 60000)))
  for (let i = 0; i < 120; i++) {
    const day = laDate(new Date(now.getTime() + i * 864e5))
    for (const t of SLOTS[kind]) {
      const at = laToUtc(day, t)
      if (at.getTime() < now.getTime() + 15 * 60000) continue
      if (!takenSet.has(Math.round(at.getTime() / 60000))) return at
    }
  }
  return new Date(now.getTime() + 864e5)
}

const TOOL = {
  name: 'write_post',
  description: 'Write the Instagram caption.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      hook: { type: 'string', description: 'First line, under 125 characters (what shows before "more"). Short, scroll-stopping, honest, something she would say out loud. Not all caps, no greeting, no hashtag.' },
      body: { type: 'string', description: '2-3 short sentences of real, useful value tied to the hook.' },
      cta: { type: 'string', description: 'Comment-keyword call to action using EXACTLY the given keyword, e.g. "Comment READY and I\'ll send you the app."' },
      hashtags: { type: 'array', items: { type: 'string' }, description: '3-5 relevant hashtags, each starting with #. Instagram allows 5 at most.' },
    },
    required: ['hook', 'body', 'cta', 'hashtags'],
  },
}

const SYSTEM =
  'You write Instagram captions for Lyfe Up Fitness, a wellness app for women who put everyone else first: workouts done for her, meals that fit her budget and calories. ' +
  'Audience: African American women tired of diet culture who want to feel strong and energized in their own skin. Sender: Asa, a male wellness/fitness coach and one of the people behind the app. ' +
  'Voice: warm, real, never pushy. Never invent results, testimonials, numbers or prices. Never promise weight-loss amounts or timelines. No medical advice. ' +
  'If you mention price, use exactly: "$10.99 a month. Less than a water bottle a day."'

export async function writeCaption(note: string, pillar: string, keyword: string, voice?: string): Promise<{ caption: string; hashtags: string } | null> {
  if (!anthropicConfigured() || !note.trim()) return null
  const client = new Anthropic()
  for (const model of ['claude-haiku-5-5', 'claude-haiku-4-5-20251001']) {
    try {
      const msg = await client.messages.create({
        model, max_tokens: 800, system: voice ? `${SYSTEM}\n\nWrite in Asa's voice:\n${voice}` : SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'write_post' },
        messages: [{ role: 'user', content: `Pillar: ${PILLAR_LABEL[pillar] || pillar}\nKeyword for the call to action: ${keyword}\nWhat the post shows: ${note}` }],
      })
      const b = msg.content.find((x) => x.type === 'tool_use')
      if (!b || b.type !== 'tool_use') return null
      const o = b.input as { hook?: string; body?: string; cta?: string; hashtags?: string[] }
      const tags = (o.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')
      return { caption: humanize([o.hook, o.body, o.cta].filter(Boolean).join('\n\n')), hashtags: capHashtags(tags) }
    } catch { /* try next model */ }
  }
  return null
}

// ---- Auto-refill (Asa 2026-12-24: "keep auto post until I say stop") ----
// Keeps each account's reel queue REFILL_DAYS ahead by reusing videos it already
// posted, least-recently-used first, each with a fresh caption. Turn off with
// MM_AUTO_REFILL=off. Adds at most `max` posts per run (the hourly run tops it up).
const REFILL_AHEAD = 6 // scheduled reels to keep waiting (3 days at 2 a day)

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>

export async function refillQueue(svc: Svc, account: string, now: Date, max = 2): Promise<number> {
  if (process.env.MM_AUTO_REFILL === 'off') return 0
  const { data: rows } = await svc.from('scheduled_posts')
    .select('media_url, media_type, pillar, keyword, source_note, caption, scheduled_at, status')
    .eq('account', account).eq('ig_kind', 'reel').eq('media_type', 'video').not('media_url', 'is', null)
    .order('scheduled_at', { ascending: false }).limit(500)
  if (!rows?.length) return 0
  const waiting = rows.filter((r) => r.status === 'scheduled' && Date.parse(r.scheduled_at) > now.getTime()).length
  let need = Math.min(max, REFILL_AHEAD - waiting)
  if (need <= 0) return 0

  // One entry per video, with the last time it was (or will be) used.
  const lib = new Map<string, { row: (typeof rows)[number]; last: number; captions: string[] }>()
  for (const r of rows) {
    const v = lib.get(r.media_url)
    if (!v) lib.set(r.media_url, { row: r, last: Date.parse(r.scheduled_at), captions: r.caption ? [r.caption] : [] })
    else if (r.caption && v.captions.length < 3) v.captions.push(r.caption)
  }
  const { data: takenRows } = await svc.from('scheduled_posts').select('scheduled_at').eq('account', account)
    .in('ig_kind', ['reel', 'feed']).in('status', ['scheduled', 'publishing', 'published']).gte('scheduled_at', now.toISOString())
  const taken = (takenRows || []).map((t) => new Date(t.scheduled_at))

  const voice = await voiceText(svc)
  let added = 0
  while (need-- > 0) {
    const pick = Array.from(lib.values()).sort((a, b) => a.last - b.last)[0]
    const { row } = pick
    const keyword = row.keyword || 'READY'
    // Describe the video from a real past caption (internal notes use names like "6 PM Spiral").
    const about = (pick.captions[pick.captions.length - 1] || '').split('\n').slice(0, 3).join(' ') || 'a Lyfe Up Fitness meal video'
    const avoid = pick.captions.map((c: string) => c.split('\n')[0]).join(' | ')
    const w = await writeCaption(`${about}\n(Write a NEW caption with a different hook than these past ones: ${avoid}. Do not name a day of the week. Never use internal video names like "6 PM Spiral" or "Teacher". Mention that Lyfe Up picks the meal for her.)`, row.pillar || 'meal', keyword, voice)
    if (!w) break // no caption writer: leave the queue as is rather than repeat old text
    const at = nextOpenSlot('reel', taken, now)
    const { error } = await svc.from('scheduled_posts').insert({
      platform: 'instagram', content_type: 'reel', caption: w.caption, hashtags: w.hashtags,
      media_url: row.media_url, media_type: 'video', scheduled_at: at.toISOString(), status: 'scheduled',
      account, ig_kind: 'reel', pillar: row.pillar || 'meal', keyword, source_note: row.source_note || null,
    })
    if (error) break
    taken.push(at); pick.last = at.getTime(); pick.captions.unshift(w.caption); added++
  }
  return added
}

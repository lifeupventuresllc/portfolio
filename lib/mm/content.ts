import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'
import type { Account } from './messages'

// Content plan per account (Asa, 2026-12-05):
//   @lyfeupfitness → reels/feed + stories
//   @_asaluke      → stories only
export const KINDS_FOR: Record<Account, ('reel' | 'feed' | 'story')[]> = {
  lyfeupfitness: ['reel', 'feed', 'story'],
  _asaluke: ['story'],
}

// Posting times, Los Angeles time.
const SLOTS: Record<'reel' | 'feed' | 'story', string[]> = {
  reel: ['11:30'],
  feed: ['11:30'],
  story: ['08:30', '12:30', '16:00', '19:00', '21:00'],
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
      hook: { type: 'string', description: 'First line. Short, scroll-stopping, honest. Not all caps.' },
      body: { type: 'string', description: '2-3 short sentences of real, useful value tied to the hook.' },
      cta: { type: 'string', description: 'Comment-keyword call to action using EXACTLY the given keyword, e.g. "Comment READY and I\'ll send you the app."' },
      hashtags: { type: 'array', items: { type: 'string' }, description: '5-8 relevant hashtags, each starting with #.' },
    },
    required: ['hook', 'body', 'cta', 'hashtags'],
  },
}

const SYSTEM =
  'You write Instagram captions for Lyfe Up Fitness, a wellness app for women who put everyone else first: workouts done for her, meals that fit her budget and calories. ' +
  'Audience: African American women tired of diet culture who want to feel strong and energized in their own skin. Sender: Asa, a male wellness/fitness coach and one of the people behind the app. ' +
  'Voice: warm, real, never pushy. Never invent results, testimonials, numbers or prices. Never promise weight-loss amounts or timelines. No medical advice. ' +
  'If you mention price, use exactly: "$10.99 a month. Less than a water bottle a day."'

export async function writeCaption(note: string, pillar: string, keyword: string): Promise<{ caption: string; hashtags: string } | null> {
  if (!anthropicConfigured() || !note.trim()) return null
  const client = new Anthropic()
  for (const model of ['claude-haiku-5-5', 'claude-haiku-4-5-20251001']) {
    try {
      const msg = await client.messages.create({
        model, max_tokens: 800, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'write_post' },
        messages: [{ role: 'user', content: `Pillar: ${PILLAR_LABEL[pillar] || pillar}\nKeyword for the call to action: ${keyword}\nWhat the post shows: ${note}` }],
      })
      const b = msg.content.find((x) => x.type === 'tool_use')
      if (!b || b.type !== 'tool_use') return null
      const o = b.input as { hook?: string; body?: string; cta?: string; hashtags?: string[] }
      const tags = (o.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')
      return { caption: [o.hook, o.body, o.cta].filter(Boolean).join('\n\n'), hashtags: tags }
    } catch { /* try next model */ }
  }
  return null
}

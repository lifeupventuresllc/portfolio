// Daily stories (Asa, 2027-01-01): 3 to 5 a day per account, no clicks. We post 4:
// morning, lunch, dinner, night (US Eastern, where most of our women are).
// Instagram posts from our own machine; Buffer copies each one to Facebook (lib/mm/buffer.ts).
// Pictures are ready-made in public/stories: <part>-<1..8>-ig.jpg says "Reply READY"
// (ManyChat answers), -fb.jpg says "Get the app at asaluke.io". Off switch: MM_STORIES=off.
import { KINDS_FOR, STORY_SLOTS, laToUtc } from './content'
import type { Account } from './messages'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>

const SITE = 'https://www.asaluke.io/stories'
const PARTS = ['am', 'noon', 'pm', 'night'] as const // same order as STORY_SLOTS
const PILLAR = { am: 'workout', noon: 'myth', pm: 'meal', night: 'myth' } as const
const SETS = 8
const DAY = 864e5
const laDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })

export type Story = { at: Date; url: string; part: (typeof PARTS)[number] }

// The stories for one LA day. Each part of the day steps through its own 8 pictures,
// starting at a different one, so a day never looks like the day before.
export function storiesFor(day: string): Story[] {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY)
  return PARTS.map((part, i) => ({ part, at: laToUtc(day, STORY_SLOTS[i]), url: `${SITE}/${part}-${((n + i * 3) % SETS) + 1}-ig.jpg` }))
}

export const facebookStory = (igUrl: string) => igUrl.replace(/-ig\.jpg$/, '-fb.jpg')

// Hourly: make sure the next 24 hours of stories are waiting. Safe to run any number of times.
export async function fillStories(svc: Svc, account: string, now: Date): Promise<number> {
  // @_asaluke is Asa's own page: only Asa adds stories there.
  if (process.env.MM_STORIES === 'off' || account !== 'lyfeupfitness' || !KINDS_FOR[account as Account]?.includes('story')) return 0
  const until = now.getTime() + DAY
  const want = [0, 1].flatMap((d) => storiesFor(laDate(new Date(now.getTime() + d * DAY)))).filter((s) => s.at.getTime() > now.getTime() && s.at.getTime() <= until)
  if (!want.length) return 0
  const { data: have, error } = await svc.from('scheduled_posts').select('scheduled_at').eq('account', account).eq('ig_kind', 'story').gte('scheduled_at', now.toISOString())
  if (error) throw new Error(error.message) // not sure what is already waiting: add nothing
  const taken = new Set((have || []).map((h) => Date.parse(h.scheduled_at)))
  const rows = want.filter((s) => !taken.has(s.at.getTime())).map((s) => ({
    platform: 'instagram', content_type: 'story', caption: '', media_url: s.url, media_type: 'image',
    scheduled_at: s.at.toISOString(), status: 'scheduled', account, ig_kind: 'story', pillar: PILLAR[s.part], keyword: 'READY', source_note: 'auto story',
  }))
  if (!rows.length) return 0
  const { error: insErr } = await svc.from('scheduled_posts').insert(rows)
  if (insErr) throw new Error(insErr.message)
  return rows.length
}

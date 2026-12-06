// Marketing Machine rules — pure functions, no I/O (tested in tests/unit/mm-engine.test.mjs).
import {
  type Account, type ReplyKind, type Source, FOLLOWUPS, LINK_FULL, OPENERS, REPLIES,
  coldOpener, classifyReply,
} from './messages'

export type Lead = {
  id: string
  account: Account
  handle: string
  first_name: string | null
  temperature: 'warm' | 'cold'
  source: Source
  context: string | null
  opener: string | null
  opener_key: string | null
  status: string
  step: string | null
  due_at: string | null
  touch_count: number
  contacted_at: string | null
  replied_at: string | null
  last_message: string | null
  last_reply: string | null
  flag: string | null
  created_at: string
}

export type Settings = {
  cold_cap: number
  warm_cap: number
  cold_paused: boolean
  pause_reason: string | null
  price_line: string
  link: string
}

export const DAY = 864e5
export const laDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })

// What the next send to this lead says.
export function messageFor(lead: Lead, s: Settings): string {
  switch (lead.step) {
    case 'opener':
      if (lead.opener) return lead.opener
      if (lead.temperature === 'cold') return coldOpener('', 'cold_a', lead.first_name)
      return (OPENERS[lead.opener_key || 'asa_follower'] || OPENERS.asa_follower)(lead.first_name)
    case 'link': return LINK_FULL(s.link)
    case 'd1': return FOLLOWUPS.d1
    case 'd3': return FOLLOWUPS.d3
    case 'd7': return FOLLOWUPS.d7
    case 'reply': return suggestedReply(classifyReply(lead.last_reply || ''), s)
    case 'stop_ack': return REPLIES.stop
    default: return ''
  }
}

export function suggestedReply(kind: ReplyKind, s: Settings): string {
  switch (kind) {
    case 'price': return `${REPLIES.price(s.price_line)} Want me to send you the link?`
    case 'tried': return `${REPLIES.tried} Want me to send you the link?`
    case 'time': return `${REPLIES.time} Want me to send you the link?`
    case 'afford': return `${REPLIES.afford} Want me to send you the link?`
    case 'health': return REPLIES.health
    default: return `Love that! What's the one thing you'd most want to change right now: energy, weight, or just being consistent?`
  }
}

type Patch = Partial<Lead> & { status: string }

// After Asa taps "Mark sent".
export function afterSent(lead: Lead, now: Date): Patch {
  const t = now.getTime()
  const base = { touch_count: lead.touch_count + 1, last_message: null as string | null }
  switch (lead.step) {
    case 'opener': return { ...base, status: 'contacted', step: 'd1', due_at: new Date(t + 1 * DAY).toISOString(), contacted_at: now.toISOString() }
    case 'd1': return { ...base, status: 'contacted', step: 'd3', due_at: new Date(t + 2 * DAY).toISOString() }
    case 'd3': return { ...base, status: 'contacted', step: 'd7', due_at: new Date(t + 4 * DAY).toISOString() }
    case 'd7': return { ...base, status: 'nurture', step: null, due_at: null }
    case 'link': return { ...base, status: 'link_sent', step: null, due_at: null }
    case 'reply': return { ...base, status: 'replied', step: null, due_at: null }
    case 'stop_ack': return { ...base, status: 'dnc', step: null, due_at: null }
    default: return { ...base, status: lead.status }
  }
}

// After Asa pastes her reply.
export function afterReply(lead: Lead, text: string, now: Date): Patch & { kind: ReplyKind } {
  const kind = classifyReply(text)
  if (lead.status === 'dnc') return { kind: 'stop', status: 'dnc', step: null, due_at: null, last_reply: text }
  const common = { last_reply: text, replied_at: now.toISOString(), due_at: now.toISOString() }
  if (kind === 'stop') return { kind, ...common, status: 'dnc', step: 'stop_ack' }
  if (kind === 'health') return { kind, ...common, status: 'replied', step: 'reply', flag: 'health' }
  if (kind === 'yes') return { kind, ...common, status: 'replied', step: 'link' }
  return { kind, ...common, status: 'replied', step: 'reply' }
}

const STEP_RANK: Record<string, number> = { link: 0, reply: 1, stop_ack: 2, d1: 4, d3: 4, d7: 4, opener: 6 }
const SOURCE_RANK: Partial<Record<Source, number>> = { story_reply: 0, comment: 1, story_mention: 1, dm_first: 0, follower: 2, like: 3 }

// Today's Send Queue for one account. `coldSentToday` = cold openers already sent today.
export function buildQueue(leads: Lead[], s: Settings, now: Date, coldSentToday: number, warmSentToday: number): Lead[] {
  const due = leads.filter((l) => !!l.step && (l.status !== 'dnc' || l.step === 'stop_ack'))
    .filter((l) => !l.due_at || new Date(l.due_at).getTime() <= now.getTime())
  const sorted = due.sort((a, b) =>
    (STEP_RANK[a.step!] ?? 9) - (STEP_RANK[b.step!] ?? 9) ||
    (a.temperature === b.temperature ? 0 : a.temperature === 'warm' ? -1 : 1) ||
    (SOURCE_RANK[a.source] ?? 5) - (SOURCE_RANK[b.source] ?? 5) ||
    a.created_at.localeCompare(b.created_at))
  let coldLeft = s.cold_paused ? 0 : Math.max(0, s.cold_cap - coldSentToday)
  let warmLeft = Math.max(0, s.warm_cap - warmSentToday)
  const out: Lead[] = []
  for (const l of sorted) {
    if (l.step === 'opener') {
      if (l.temperature === 'cold') { if (coldLeft <= 0) continue; coldLeft-- }
      else { if (warmLeft <= 0) continue; warmLeft-- }
    }
    out.push(l)
  }
  return out
}

// Cold cap grows +5/day after the first week if replies stay healthy (playbook §7).
export function coldCapFor(startedOn: string, today: string, replyRate: number | null, base = 15): number {
  const days = Math.floor((Date.parse(today) - Date.parse(startedOn)) / DAY)
  if (days < 7) return base
  if (replyRate !== null && replyRate < 0.05) return base
  return Math.min(60, base + 5 * (days - 6))
}

// Auto-pause cold if replies drop sharply (≥30 sent in last 3 days, under 3% replies).
export function shouldPauseCold(sent3d: number, replies3d: number): boolean {
  return sent3d >= 30 && replies3d / sent3d < 0.03
}

export function cleanHandle(h: string): string {
  return h.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase()
}

export const igDmLink = (handle: string) => `https://ig.me/m/${encodeURIComponent(handle)}`

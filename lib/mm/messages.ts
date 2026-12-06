// Marketing Machine message library (2026-12-05).
// Asa's own proven messages are kept WORD FOR WORD — don't "improve" them.
// Source: Asa in chat 2026-12-05 + ~/Downloads/Marketing_Machine_Playbook.pdf.

export type Account = 'lyfeupfitness' | '_asaluke'
export const ACCOUNTS: Account[] = ['lyfeupfitness', '_asaluke']

export type Source =
  | 'follower' | 'like' | 'comment' | 'story_reply' | 'story_mention' | 'dm_first'
  | 'cold_comment' | 'past_client' | 'blueprint' | 'referral' | 'signup_inactive'

export const SOURCE_LABEL: Record<Source, string> = {
  follower: 'New follower',
  like: 'Liked a post',
  comment: 'Commented on our post',
  story_reply: 'Replied to a story',
  story_mention: 'Mentioned us in a story',
  dm_first: 'DMed us first',
  cold_comment: 'Cold · commented on a weight-loss post',
  past_client: 'Past client',
  blueprint: 'Calorie Blueprint lead',
  referral: 'Friend of a member',
  signup_inactive: 'Signed up, no first action',
}

export const WARM_SOURCES: Source[] = ['follower', 'like', 'comment', 'story_reply', 'story_mention', 'dm_first', 'past_client', 'blueprint', 'referral', 'signup_inactive']

export type Step = 'opener' | 'link' | 'd1' | 'd3' | 'd7'

const hey = (name?: string | null) => (name && name.trim() ? `Hey ${name.trim()}!` : 'Hey!')

// --- Openers -------------------------------------------------------------
// key → builder. The key is stored on the lead so reply rate is tracked per message.
export const OPENERS: Record<string, (name?: string | null) => string> = {
  // Asa's — "been working" for followers
  asa_follower: (n) =>
    `${hey(n)} I built a wellness app for women who put everyone else first. I think it'll help you out. It gives you small daily wins, nothing crazy, plus what to eat so you don't have to think about it: your plan, food spots near you, and a built-in cookbook. I think you'll benefit from it. Can I send it to you?`,
  // Playbook — likes / comments on our posts
  pb_like: (n) =>
    `${hey(n)} Thanks for the love on that post! I'm Asa, one of the people behind Lyfe Up Fitness and also a wellness/fitness coach. Curious: what made that one stand out to you? Is feeling good in your body something you've been working on lately?`,
  // Playbook — new follower (alternate, for A/B against Asa's)
  pb_follower: (n) =>
    `${hey(n)} Thanks for following! I'm Asa, one of the people behind Lyfe Up Fitness and also a wellness/fitness coach. I built it for women who are tired of diet culture and just want to feel strong and energized in their own skin. No pressure, just curious: is feeling good in your body on your mind lately, or is that a whole conversation for another day lol`,
  // Past clients
  past_client: (n) =>
    `${hey(n)} It's Asa. I've been building something I think you'd really like: a wellness app with your workouts done for you and meals that fit your budget and calories. Small daily wins, nothing crazy. Can I send it to you?`,
}

// Cold: one personal first line from her comment + the body. Body variants
// rotate so no two cold DMs in a row are word-for-word the same.
export const COLD_BODIES: Record<string, string> = {
  cold_a: `I built a wellness app for women who put everyone else first: small daily wins plus what to eat so you don't have to think about it. Can I send it to you?`,
  cold_b: `I'm Asa, a wellness/fitness coach, and I built an app for women who are tired of diet culture: workouts and meals done for you, small daily wins. Want me to send it?`,
  cold_c: `I built something for women who put everyone else first: your workouts and what to eat, planned for you, nothing crazy. Can I send it your way?`,
}

export function coldOpener(personalLine: string, bodyKey: string, name?: string | null): string {
  const line = personalLine.trim().replace(/\s+/g, ' ')
  return `${hey(name)} ${line ? line + ' ' : ''}${COLD_BODIES[bodyKey] || COLD_BODIES.cold_a}`
}

export function pickColdBody(lastKey: string | null | undefined): string {
  const keys = Object.keys(COLD_BODIES)
  const i = Math.max(0, keys.indexOf(lastKey || ''))
  return keys[(i + 1) % keys.length]
}

export function openerKeyFor(source: Source): string {
  if (source === 'like' || source === 'comment' || source === 'story_reply' || source === 'story_mention') return 'pb_like'
  if (source === 'past_client') return 'past_client'
  return 'asa_follower'
}

// --- After she says yes ---------------------------------------------------
export const LINK_FULL = (link: string) =>
  `💛 Here's the link: ${link}\n\nIt takes about 2 minutes or less to set up. Once you're in, your daily wins and meal plan are ready for you. Start with just one small win today, that's all it takes. Honest feedback helps me make it better for women like yourself`
export const LINK_SHORT = (link: string) =>
  `💛 Here's the link: ${link}\nSetup takes 2 minutes, and your daily wins and meal plan are ready right away. I'd love your honest feedback`

// --- No reply follow-ups (playbook) ---------------------------------------
export const FOLLOWUPS: Record<'d1' | 'd3' | 'd7', string> = {
  d1: `Hey! Just floating this back up. No pressure at all. If a simple plan with workouts and meals done for you sounds good, I'm happy to send the link.`,
  d3: `Quick thought: most women I talk to say the hardest part is knowing what to eat and what workout to do. That's exactly what the app handles. Want me to send it over?`,
  d7: `Last check-in from me! If the timing isn't right, totally okay. I'll be posting tips here if you ever want them. Rooting for you!`,
}

// --- Replies / objections (playbook §10) -----------------------------------
export const REPLIES = {
  price: (priceLine: string) => priceLine,
  tried: `Totally get it. This isn't a diet. It's workouts and meals done for you, so there's nothing to figure out.`,
  time: `The workouts are built to fit your day, and your meals are planned for you.`,
  afford: `Meals in the app are built around your budget, so it can help you spend less on food.`,
  stop: `No problem, rooting for you!`,
  health: `I'd love for you to check with your doctor first on that, and I'll personally get back to you too.`,
}

// Rough reply classifier so a pasted reply moves the lead the right way.
export type ReplyKind = 'yes' | 'stop' | 'price' | 'tried' | 'time' | 'afford' | 'health' | 'other'
export function classifyReply(text: string): ReplyKind {
  const t = ` ${text.toLowerCase()} `
  if (/^\W*(stop|unsubscribe|no)\W*$/.test(text.toLowerCase()) || /\b(stop messaging|stop texting|stop dm'?ing|please stop|not interested|no thanks|no thank you|leave me alone|don'?t message|do not message|remove me|unsubscribe)\b/.test(t)) return 'stop'
  if (/\b(pregnan\w*|injur\w*|surger\w*|diabet\w*|blood pressure|medical|doctor|condition|pain\w*|medication\w*|eating disorder|nursing|breastfeed\w*|postpartum)\b/.test(t)) return 'health'
  if (/\$|\b(how much|price|cost|pay)\b/.test(t)) return 'price'
  if (/\b(afford|broke|money is tight|budget)\b/.test(t)) return 'afford'
  if (/\b(tried everything|tried it all|nothing works)\b/.test(t)) return 'tried'
  if (/\b(no time|busy|don'?t have time)\b/.test(t)) return 'time'
  if (/\b(yes|yeah|yea|yep|sure|ok|okay|please|send|interested|i'?m down|absolutely|of course|definitely|love to|i need this|pls)\b/.test(t)) return 'yes'
  return 'other'
}

export const COMMENT_KEYWORDS = ['READY', 'MEALS', 'WORKOUT'] as const
export const PUBLIC_COMMENT_REPLY = 'Love this! Sending you a quick DM.'

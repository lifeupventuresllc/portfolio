// Ranks what's going wrong in the app (2026-12-29, Asa: "filter common words or
// problems that keep showing up so we can rank it… the main pressing one in red").
// Plain keyword sorting on purpose: free, instant, and nobody's words leave our
// own database. Three sources go in: what users wrote, what the app caught by
// itself (components/ProblemCatcher.tsx), and posts that failed to go out.

export const AUTO_RE = /^\[AUTO:(video|error|server)\]\s*/
export type ProblemItem = {
  id: string
  from: 'pulse' | 'report' | 'auto' | 'post'
  who: string // same person = same key, so one person can't push a problem up alone
  text: string
  screen: string
  at: string
  weight: number // 1 minor · 2 normal · 3 couldn't continue
  hint?: string // pulse-check category
}
export type Problem = {
  key: string; title: string; people: number; told: number; caught: number
  score: number; last: string; example: string; items: ProblemItem[]
}
export type Word = { word: string; count: number; ids: string[] }

const AREAS: { key: string; title: string; re: RegExp }[] = [
  { key: 'video', title: 'Videos', re: /\b(videos?|clips?|black screen)\b/i },
  { key: 'login', title: 'Signing in', re: /\b(log ?in|logged out|sign(ed|ing)? ?(in|up|out)|password)\b/i },
  { key: 'pay', title: 'Paying', re: /\b(pay(ing|ment|ments)?|paid|charged?|credit card|subscri\w+|refund\w*|checkout|paywall)\b/i },
  { key: 'meals', title: 'Meals', re: /\b(meals?|foods?|recipes?|calories?|grocer\w+|nutrition|snacks?|protein|breakfast|lunch|dinner)\b/i },
  { key: 'workout', title: 'Workouts', re: /\b(workouts?|exercises?|weights?|reps?|sets?|swap\w*|timer|dumbbells?|gym|rest day)\b/i },
  { key: 'coach', title: 'Coach chat', re: /\b(coach|chat\w*|mic|microphone|voice)\b/i },
  { key: 'intake', title: 'The first questions', re: /\b(intakes?|questions?|quiz|onboarding)\b/i },
  { key: 'speed', title: 'Slow or stuck pages', re: /\b(slow\w*|load\w*|fr[eo]ez\w*|frozen|stuck|crash\w*|blank|lag\w*|glitch\w*|spinn\w*)\b/i },
  { key: 'confusing', title: 'Confusing screens', re: /\b(confus\w*|(can'?t|cannot|could ?n[o']t|couldn'?t) find|where (is|do)|how do i|(don'?t|did ?n[o']t|didn'?t) (understand|know))\b/i },
]
const TITLES: Record<string, string> = Object.fromEntries(AREAS.map((a) => [a.key, a.title]))
TITLES.posting = 'Posts that did not go out'
TITLES.other = 'Other parts of the app'

export function areaFromScreen(screen: string): string {
  const s = screen.toLowerCase()
  if (/\/plan\/(workout|today)/.test(s)) return 'workout'
  if (/\/plan\/(nutrition|meals|food)/.test(s)) return 'meals'
  if (/intake|find-your-fix|blueprint/.test(s)) return 'intake'
  if (/login|signup|reset-password/.test(s)) return 'login'
  if (/coach|chat/.test(s)) return 'coach'
  if (/subscribe|checkout/.test(s)) return 'pay'
  return 'other'
}

function areaOf(i: ProblemItem): string {
  if (i.from === 'post') return 'posting'
  if (i.from === 'auto') return i.text.startsWith('A video') ? 'video' : areaFromScreen(i.screen)
  const hit = AREAS.find((a) => a.re.test(i.text))
  if (hit) return hit.key
  if (i.hint === 'workout' || i.hint === 'meals' || i.hint === 'coach') return i.hint
  return areaFromScreen(i.screen)
}

// Most pressing first: how many different people × how badly it stopped them.
export function rankProblems(items: ProblemItem[]): Problem[] {
  const by = new Map<string, ProblemItem[]>()
  for (const i of items) { const k = areaOf(i); by.set(k, [...(by.get(k) || []), i]) }
  return Array.from(by.entries()).map(([key, list]) => {
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at))
    const worst = new Map<string, number>()
    for (const i of list) worst.set(i.who, Math.max(worst.get(i.who) || 0, i.weight))
    const told = list.filter((i) => i.from === 'pulse' || i.from === 'report')
    const best = sorted.find((i) => i.from !== 'auto' && i.text) || sorted[0]
    return {
      key, title: TITLES[key], people: worst.size, told: told.length, caught: list.length - told.length,
      score: Array.from(worst.values()).reduce((a, b) => a + b, 0) + Math.min(0.9, list.length / 100),
      last: sorted[0].at, example: best.text, items: sorted,
    }
  }).sort((a, b) => b.score - a.score || b.last.localeCompare(a.last))
}

const SKIP = new Set(('the and for that this with have has had was were are but not you your they them she her his him its it\'s from when what which who how why can can\'t cant could couldn\'t would should will won\'t wont don\'t dont didn\'t didnt doesn\'t doesnt isn\'t isnt wasn\'t just like really very too also then than there their here some any all one get got getting out off into over about after before again still even more most much only app because been being did does doing i\'m i\'ve im ive let lets make made want wanted need needs please thanks thank think know see way thing things something everything nothing maybe would\'ve going goes went keep keeps try tried trying').split(' '))

// Words that show up in 2 or more different complaints.
export function commonWords(items: ProblemItem[], max = 8): Word[] {
  const by = new Map<string, Set<string>>()
  for (const i of items) {
    if (i.from !== 'pulse' && i.from !== 'report') continue
    const words = i.text.toLowerCase().replace(/[’‘]/g, "'").match(/[a-z][a-z']{2,}/g) || []
    for (const raw of Array.from(new Set(words))) {
      if (SKIP.has(raw)) continue
      const w = raw.length > 4 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw
      by.set(w, (by.get(w) || new Set<string>()).add(i.id))
    }
  }
  return Array.from(by.entries()).map(([word, ids]) => ({ word, count: ids.size, ids: Array.from(ids) }))
    .filter((w) => w.count >= 2).sort((a, b) => b.count - a.count || a.word.localeCompare(b.word)).slice(0, max)
}

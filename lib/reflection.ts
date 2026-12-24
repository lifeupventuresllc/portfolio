// Daily Follow-up + Weekly Reflection (2026-12-24, asked for by a real app user;
// Asa: "simple, not a lot of typing", mockup ~/Desktop/Reflection-Mockup.html).
// Each evening she taps 3 times (how today felt, what helped, what got in the
// way). Sunday the app turns her taps into a one-page "Your Week" she can
// download. Stored in challenge_progress like the other daily marker rows:
//   note '__reflect__'  measurements { mood: 1-5, helped: string[], blockers: string[] }
//   note '__focus__'    measurements { week: 'YYYY-MM-DD' (Monday), focus: string }
// so no migration is needed. Every reader of challenge_progress filters by note.
// Own copy of the day math: this file is also used in the browser, and
// lib/localdate.ts reads server cookies.
function addDaysISO(isoDate: string, delta: number): string {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

export const FACES = ['😣', '😕', '😐', '🙂', '😄'] as const

export const HELPED = [
  { key: 'workout', label: 'My workout', emoji: '💪' },
  { key: 'plan', label: 'Ate on plan', emoji: '🍽️' },
  { key: 'water', label: 'Water', emoji: '💧' },
  { key: 'sleep', label: 'Good sleep', emoji: '😴' },
  { key: 'walk', label: 'A walk', emoji: '🚶🏾‍♀️' },
  { key: 'metime', label: 'Me time', emoji: '🙏🏾' },
  { key: 'friend', label: 'A friend', emoji: '👯' },
] as const

export const BLOCKERS = [
  { key: 'time', label: 'No time', emoji: '⏰' },
  { key: 'tired', label: 'Tired', emoji: '😮‍💨' },
  { key: 'stress', label: 'Stress', emoji: '😤' },
  { key: 'cravings', label: 'Cravings', emoji: '🍩' },
  { key: 'family', label: 'Family stuff', emoji: '👨‍👩‍👧' },
  { key: 'nothing', label: 'Nothing!', emoji: '✨' },
] as const

const HELPED_KEYS = new Set<string>(HELPED.map((h) => h.key))
const BLOCKER_KEYS = new Set<string>(BLOCKERS.map((b) => b.key))
export const cleanHelped = (a: unknown) => (Array.isArray(a) ? a.filter((k) => HELPED_KEYS.has(String(k))).map(String).slice(0, 7) : [])
export const cleanBlockers = (a: unknown) => (Array.isArray(a) ? a.filter((k) => BLOCKER_KEYS.has(String(k))).map(String).slice(0, 6) : [])

// Plain, kind sentences for the weekly page. No emojis there (Asa 2026-12-24),
// only the daily faces.
const CARRIED: Record<string, string> = {
  workout: 'Your workout days were your best days.',
  plan: 'Eating on plan showed up on your best days.',
  water: 'Drinking your water helped your best days.',
  sleep: 'Good sleep came before your best days.',
  walk: 'Your walks lifted your best days.',
  metime: 'Taking time for yourself carried your best days.',
  friend: 'Time with a friend made your best days better.',
}
const HEAVY: Record<string, string> = {
  time: "Time was tight. That's not failing. Short and simple still counts.",
  tired: "You felt tired. That's not failing. That's a signal to rest.",
  stress: "Stress was heavy this week. Be gentle with yourself. You kept going.",
  cravings: "Cravings came up. That's normal. They pass, and you're still on your way.",
  family: "Family needed you this week. Caring for them is not a step backward.",
}
const STEPS: Record<string, string[]> = {
  time: ['A 10-minute workout counts', 'Plan tomorrow tonight', 'Keep my workouts'],
  tired: ['In bed by 10:30', 'One rest day, guilt-free', 'More water'],
  stress: ['Five quiet minutes a day', 'A walk after dinner', 'Keep my workouts'],
  cravings: ['A snack I planned ahead', 'More water', 'Protein at breakfast'],
  family: ['A walk with my family', 'Plan meals for everyone', 'Five minutes just for me'],
  none: ['Keep my workouts', 'More water', 'In bed by 10:30'],
}

export type ReflectRow = { logged_on: string; measurements: { mood?: number; helped?: string[]; blockers?: string[] } | null }

// Monday of the local week that contains `day` (YYYY-MM-DD).
export function weekStart(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay() // 0 Sun … 6 Sat
  return addDaysISO(day, dow === 0 ? -6 : 1 - dow)
}

const top = (counts: Map<string, number>) => Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null

export function buildWeek(rows: ReflectRow[], showedUpDays: Set<string>, today: string, weekOf = weekStart(today)) {
  const byDay = new Map(rows.map((r) => [r.logged_on, r.measurements || {}]))
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDaysISO(weekOf, i)
    const m = byDay.get(d)
    return { day: d, label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], mood: m?.mood || null, future: d > today }
  })
  const inWeek = rows.filter((r) => r.logged_on >= weekOf && r.logged_on <= addDaysISO(weekOf, 6))
  const showed = days.filter((d) => !d.future && (byDay.has(d.day) || showedUpDays.has(d.day))).length
  const passed = days.filter((d) => !d.future).length

  // What carried her: the thing she tapped most on her good days (mood 4-5),
  // or on any day if she had no good days yet.
  const good = inWeek.filter((r) => (r.measurements?.mood || 0) >= 4)
  const helpedCount = new Map<string, number>()
  for (const r of good.length ? good : inWeek) for (const k of r.measurements?.helped || []) helpedCount.set(k, (helpedCount.get(k) || 0) + 1)
  const carriedKey = top(helpedCount)
  const blockCount = new Map<string, number>()
  for (const r of inWeek) for (const k of r.measurements?.blockers || []) if (k !== 'nothing') blockCount.set(k, (blockCount.get(k) || 0) + 1)
  const heavyKey = top(blockCount)

  // Growing: good days per week for the last 3 weeks, this week last.
  const growing = [2, 1, 0].map((back) => {
    const ws = addDaysISO(weekOf, -7 * back)
    return rows.filter((r) => r.logged_on >= ws && r.logged_on <= addDaysISO(ws, 6) && (r.measurements?.mood || 0) >= 4).length
  })

  return {
    weekOf, days, showed, passed, entries: inWeek.length,
    carried: carriedKey ? CARRIED[carriedKey] : null,
    heavy: heavyKey ? HEAVY[heavyKey] : inWeek.length ? 'Nothing big got in your way this week. Keep that going.' : null,
    growing,
    steps: STEPS[heavyKey || 'none'],
  }
}

export type WeekSummary = ReturnType<typeof buildWeek>

export function weekRangeLabel(weekOf: string): string {
  const f = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
  const end = addDaysISO(weekOf, 6)
  const a = f(weekOf), b = f(end)
  return a.split(' ')[0] === b.split(' ')[0] ? `${a}–${b.split(' ')[1]}` : `${a} – ${b}`
}

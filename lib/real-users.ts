// Who counts as a real user, and who really used the app (2026-12-30, Asa: don't
// count the fitness test accounts, anything Asa Luke / booking Asa Luke, or the
// Lyfe Up admin account; add a number for people who did something real).
type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>
export type ActiveRow = { user_id: string; day: string; is_guest: boolean; src: string | null }

export const MINE = 'mine' // user_source.src for guests on a browser Asa runs the admin page from
const TEST_USER = 'a756cda3-5ed1-4906-9450-d60e4c72916a' // standing test account
// "_" matches any one character: asa_luke = "Asa Luke", "asa.luke", "asa-luke".
const EMAILS = ['%asaluke%', '%asa_luke%', '%asaredic%', '%asa_redic%', '%lifeupventure%', '%lyfeupfit%', '%lifeupfit%', '%fitnesstes%']
const NAMES = ['%asaluke%', '%asa luke%', '%asa redic%', 'test guest%']

export const laDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
export const daysAgo = (n: number) => laDay(new Date(Date.now() - n * 864e5))

// Supabase gives back at most 1,000 rows at a time.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function all<T>(q: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data as T[]))
    if (data.length < 1000) break
  }
  return out
}

// Asa's own accounts: id → a label to show on /admin/users.
export async function ownAccounts(svc: Svc): Promise<Map<string, string>> {
  type P = { id: string; email: string | null }
  type E = { user_id: string; name: string | null; email: string | null }
  const mail = EMAILS.map((p) => `email.ilike.${p}`)
  const [staff, profiles, enrolled, marked] = await Promise.all([
    all<P>((a, b) => svc.from('profiles').select('id, email').in('role', ['admin', 'support']).order('id').range(a, b)),
    all<P>((a, b) => svc.from('profiles').select('id, email').or(mail.join(',')).order('id').range(a, b)),
    all<E>((a, b) => svc.from('challenge_enrollments').select('id, user_id, name, email').not('user_id', 'is', null).or([...mail, ...NAMES.map((p) => `name.ilike.${p}`)].join(',')).order('id').range(a, b)),
    all<{ user_id: string }>((a, b) => svc.from('user_source').select('user_id').eq('src', MINE).order('user_id').range(a, b)),
  ])
  const own = new Map<string, string>([[TEST_USER, 'Test account']])
  for (const m of marked) own.set(m.user_id, 'Guest on your own browser')
  for (const e of enrolled) own.set(e.user_id, e.email || e.name || 'Guest')
  for (const p of [...profiles, ...staff]) own.set(p.id, p.email || 'Admin')
  return own
}

// used = tapped anything in the app that day. real = finished or logged a workout,
// check-in, photo or meal, or tapped a choice in Nutrition.
export async function loadActivity(svc: Svc, own: { has(id: string): boolean }): Promise<{ used: ActiveRow[]; real: ActiveRow[] }> {
  type T = { user_id: string; created_at: string }
  const start = daysAgo(29)
  const since = new Date(Date.now() - 31 * 864e5).toISOString()
  const [active, progress, food, taps] = await Promise.all([
    all<ActiveRow>((a, b) => svc.from('daily_active').select('user_id, day, is_guest, src').gte('day', start).order('day').order('user_id').range(a, b)),
    all<T>((a, b) => svc.from('challenge_progress').select('id, user_id, created_at').not('user_id', 'is', null).or('note.is.null,note.neq.__feedback__').gte('created_at', since).order('id').range(a, b)),
    all<T>((a, b) => svc.from('challenge_food_log').select('id, user_id, created_at').not('user_id', 'is', null).gte('created_at', since).order('id').range(a, b)),
    all<T>((a, b) => svc.from('events').select('id, user_id, created_at').eq('event_type', 'nutrition_tap').not('user_id', 'is', null).gte('created_at', since).order('id').range(a, b)),
  ])
  const used = active.filter((r) => !own.has(r.user_id))
  const key = (id: string, day: string) => `${id} ${day}`
  const byDay = new Map(used.map((r) => [key(r.user_id, r.day), r]))
  const byUser = new Map(used.map((r) => [r.user_id, r]))
  const real = new Map<string, ActiveRow>()
  for (const t of [...progress, ...food, ...taps]) {
    const day = laDay(new Date(t.created_at)), k = key(t.user_id, day)
    if (day < start || own.has(t.user_id) || real.has(k)) continue
    // Did something real but the "opened the app" tap was missed: they were here, so count both.
    let row = byDay.get(k)
    if (!row) { row = { ...(byUser.get(t.user_id) || { user_id: t.user_id, is_guest: true, src: null }), day }; used.push(row) }
    real.set(k, row)
  }
  return { used, real: Array.from(real.values()) }
}

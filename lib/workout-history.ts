// ============================================================
// Workout history + "Do this workout again" (2026-12-13, Asa approved:
// "make it simple to use and access").
//
// One row per finished workout lives in workout_sessions (migration 056):
// name, time, the exact moves, and every set she logged. Before 056 is run
// (or for workouts finished before it), history is rebuilt from what was
// already saved: the done days (challenge_progress '__daily__') plus the
// set rows (workout_set_logs) grouped by her local day. Nothing here ever
// throws on a missing table.
//
// Doing one again: the same moves, her NEWEST weights (not the old ones),
// and any move that was removed or doesn't fit her gear today is swapped
// for the closest move (swap-options.ts), with a plain note.
// ============================================================
import { createServiceClient } from './supabase/server'
import { addDaysISO, getTimezone, localDateISO } from './localdate'
import { ATOMIC_LIBRARY } from './exercise-library'
import { COMBO_MOVES } from './combo-moves'
import { swapOptionsFor, fitsHere } from './swap-options'
import { weightLabel, type HomeWeights, type WeightTag } from './weight-tags'
import { pickWeight, type WeightPerson } from './weight-picker'
import { withWeight, type Block, type Move } from './workout-blocks'
import { exerciseVideo } from './exercise-videos'
import { cueOrHowTo, howToFor } from './exercise-howto'
import type { Injury } from './workout-exercises'
import type { AlwaysSwaps } from './always-swaps'

type Svc = ReturnType<typeof createServiceClient>

export interface LoggedSet { name: string; set: number; reps?: number; lb?: number }

export interface HistoryItem {
  id: string            // a session uuid, or "day-YYYY-MM-DD" (rebuilt from older data)
  date: string          // her local day, YYYY-MM-DD
  title: string
  minutes: number | null
  moves: number
}

export interface HistoryRow {
  name: string
  tag: WeightTag | null
  sets: { reps?: number; lb?: number }[]   // what she logged
  plan?: string                            // "3 × 12" when she logged nothing for it
}

export interface HistoryDetail extends HistoryItem {
  rows: HistoryRow[]
  blocks: Block[]
  createdAt?: string    // when the session was saved (the moment she finished)
}

/** The table isn't there yet (056 not run). */
export const missingTable = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /workout_sessions/.test(e.message || ''))

const KNOWN = new Set([...ATOMIC_LIBRARY.map((e) => e.name), ...COMBO_MOVES.map((m) => m.name)])
const DAY_ID = /^day-(\d{4}-\d{2}-\d{2})$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const cleanTitle = (t: string) => t.replace(/^Day \d+:\s*/, '').trim() || 'Workout'

// ---------- saving ----------

const num = (v: unknown, max: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < max ? n : undefined }
const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.slice(0, max) : '')

/** Keep only what a replay needs, from a client-sent Block[] (never trusted as-is). */
export function cleanBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return []
  const out: Block[] = []
  for (const b of raw.slice(0, 30) as Record<string, unknown>[]) {
    const kind = b?.kind === 'warmup' || b?.kind === 'cooldown' ? b.kind : b?.kind === 'exercise' ? 'exercise' : null
    if (!kind) continue
    const moves: Move[] = (Array.isArray(b.moves) ? b.moves.slice(0, 6) : []).map((m: Record<string, unknown>) => {
      const reps = (Array.isArray(m?.reps) ? m.reps.slice(0, 10) : []).map((r: unknown) => Math.max(0, Math.min(200, Math.round(Number(r) || 0))))
      const img = str(m?.imageUrl, 300)
      return {
        name: str(m?.name), reps: reps.length ? reps : [10],
        ...(num(m?.seconds, 7200) ? { seconds: num(m?.seconds, 7200) } : {}),
        ...(m?.eachSide ? { eachSide: true } : {}),
        ...(img.startsWith('/images/') ? { imageUrl: img } : {}),
        ...(num(m?.weightLb, 1000) ? { weightLb: num(m?.weightLb, 1000) } : {}),
      } as Move
    }).filter((m: Move) => m.name)
    const lines = Array.isArray(b.lines) ? (b.lines as unknown[]).slice(0, 12).map((l) => str(l, 200)).filter(Boolean) : undefined
    if (kind === 'exercise' && !moves.length) continue
    out.push({ kind, moves, rounds: Math.max(1, Math.min(10, Math.round(Number(b.rounds) || 1))), restSec: Math.max(0, Math.min(600, Math.round(Number(b.restSec) || 0))), ...(lines ? { lines } : {}), ...(b.abs ? { abs: true } : {}) })
  }
  return out
}

export function cleanSets(raw: unknown): LoggedSet[] {
  if (!Array.isArray(raw)) return []
  return (raw.slice(0, 300) as Record<string, unknown>[]).map((s) => ({
    name: str(s?.name), set: Math.max(0, Math.min(20, Math.round(Number(s?.set) || 0))),
    ...(num(s?.reps, 500) ? { reps: Math.round(num(s?.reps, 500)!) } : {}),
    ...(num(s?.lb, 1000) ? { lb: num(s?.lb, 1000) } : {}),
  })).filter((s) => s.name)
}

/** Save one finished workout. Returns false (quietly) if 056 isn't run. */
export async function saveSession(svc: Svc, row: { enrollmentId: string; userId: string; title: string; minutes?: number; blocks: Block[]; sets: LoggedSet[]; replayOf?: string }): Promise<{ ok: boolean; id?: string }> {
  const moveCount = row.blocks.filter((b) => b.kind === 'exercise').reduce((t, b) => t + b.moves.length, 0)
  const { data, error } = await svc.from('workout_sessions').insert({
    enrollment_id: row.enrollmentId, user_id: row.userId, done_on: localDateISO(),
    title: cleanTitle(row.title).slice(0, 80), minutes: row.minutes ?? null, move_count: moveCount,
    blocks: row.blocks, sets: row.sets, replay_of: row.replayOf && UUID.test(row.replayOf) ? row.replayOf : null,
  }).select('id').maybeSingle()
  if (error) {
    if (!missingTable(error)) console.error('workout_sessions insert:', error.message)
    return { ok: false }
  }
  return { ok: true, id: data?.id as string | undefined }
}

// ---------- reading ----------

interface SetRow { exercise_name: string; set_index: number | null; weight_lb?: number | string | null; created_at: string }

async function setRowsSince(svc: Svc, enrollmentId: string, sinceISO?: string): Promise<SetRow[]> {
  const cols = 'exercise_name, set_index, weight_lb, created_at'
  const q = (c: string) => {
    let x = svc.from('workout_set_logs').select(c).eq('enrollment_id', enrollmentId).order('created_at', { ascending: true }).limit(5000)
    if (sinceISO) x = x.gte('created_at', new Date(Date.parse(sinceISO + 'T00:00:00Z') - 86400000).toISOString())
    return x
  }
  let { data, error } = await q(cols)
  if (error) ({ data, error } = await q('exercise_name, set_index, created_at')) // before 052: no weight column
  return ((error ? [] : data) || []) as unknown as SetRow[]
}

/** Set rows grouped by her local day → move name → sets (in order). */
function groupByDay(rows: SetRow[]): Map<string, Map<string, { set: number; lb?: number }[]>> {
  const tz = getTimezone()
  const days = new Map<string, Map<string, { set: number; lb?: number }[]>>()
  for (const r of rows) {
    const day = localDateISO(tz, new Date(r.created_at))
    if (!days.has(day)) days.set(day, new Map())
    const m = days.get(day)!
    if (!m.has(r.exercise_name)) m.set(r.exercise_name, [])
    const lb = Number(r.weight_lb)
    m.get(r.exercise_name)!.push({ set: r.set_index ?? 0, ...(lb > 0 ? { lb } : {}) })
  }
  return days
}

/** Her finished workouts, newest first. `days` = how far back (null = everything). */
export async function listHistory(enrollmentId: string, days: number | null = 30): Promise<HistoryItem[]> {
  const svc = createServiceClient()
  const today = localDateISO()
  const since = days ? addDaysISO(today, -(days - 1)) : undefined

  let sq = svc.from('workout_sessions').select('id, done_on, title, minutes, move_count, created_at').eq('enrollment_id', enrollmentId)
    .order('done_on', { ascending: false }).order('created_at', { ascending: false }).limit(500)
  if (since) sq = sq.gte('done_on', since)
  let dq = svc.from('challenge_progress').select('logged_on, measurements').eq('enrollment_id', enrollmentId).eq('note', '__daily__')
  if (since) dq = dq.gte('logged_on', since)
  const [{ data: sessions, error: sErr }, { data: doneRows }, setRows] = await Promise.all([sq, dq, setRowsSince(svc, enrollmentId, since)])

  const items: HistoryItem[] = (sErr ? [] : sessions || []).map((s) => ({
    id: s.id as string, date: s.done_on as string, title: s.title as string,
    minutes: s.minutes == null ? null : Number(s.minutes), moves: Number(s.move_count) || 0,
  }))
  // Done days with no saved session (older workouts, or 056 not run yet).
  const covered = new Set(items.map((i) => i.date))
  const byDay = groupByDay(setRows)
  for (const r of doneRows || []) {
    const m = r.measurements as { workout?: boolean; hiit?: boolean } | null
    const day = r.logged_on as string
    if (!(m?.workout || m?.hiit) || covered.has(day)) continue
    covered.add(day)
    items.push({ id: `day-${day}`, date: day, title: m?.hiit && !m?.workout ? 'HIIT' : 'Workout', minutes: null, moves: byDay.get(day)?.size || 0 })
  }
  return items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/** Every day she finished a workout (for the calendar), from the done days. */
export async function doneDays(enrollmentId: string, sinceISO: string): Promise<Set<string>> {
  const svc = createServiceClient()
  const { data } = await svc.from('challenge_progress').select('logged_on, measurements').eq('enrollment_id', enrollmentId).eq('note', '__daily__').gte('logged_on', sinceISO)
  return new Set((data || []).filter((r) => { const m = r.measurements as { workout?: boolean; hiit?: boolean } | null; return m?.workout || m?.hiit }).map((r) => r.logged_on as string))
}

const planText = (b: Block, m: Move) => m.seconds ? `${b.rounds > 1 ? `${b.rounds} × ` : ''}${m.seconds >= 60 && m.seconds % 60 === 0 ? `${m.seconds / 60} min` : `${m.seconds} sec`}`
  : `${b.rounds} × ${m.reps[0] ?? 10}${m.eachSide ? ' each side' : ''}`

/** One workout: what she did, set by set. null = not hers / not found. */
export async function getHistoryDetail(enrollmentId: string, id: string): Promise<HistoryDetail | null> {
  const svc = createServiceClient()
  if (UUID.test(id)) {
    const { data: s, error } = await svc.from('workout_sessions').select('*').eq('id', id).eq('enrollment_id', enrollmentId).maybeSingle()
    if (error || !s) return null
    const blocks = cleanBlocks(s.blocks)
    const sets = cleanSets(s.sets)
    const rows: HistoryRow[] = []
    const seen = new Set<string>()
    for (const b of blocks) if (b.kind === 'exercise') for (const m of b.moves) {
      if (seen.has(m.name)) continue
      seen.add(m.name)
      const done = sets.filter((x) => x.name === m.name).sort((a, c) => a.set - c.set)
      rows.push({ name: m.name, tag: weightLabel(m.name), sets: done.map((x) => ({ reps: x.reps, lb: x.lb })), ...(done.length ? {} : { plan: planText(b, m) }) })
    }
    // Moves she swapped in during the workout.
    for (const x of sets) if (!seen.has(x.name)) {
      seen.add(x.name)
      rows.push({ name: x.name, tag: weightLabel(x.name), sets: sets.filter((y) => y.name === x.name).sort((a, c) => a.set - c.set).map((y) => ({ reps: y.reps, lb: y.lb })) })
    }
    return { id, date: s.done_on as string, title: s.title as string, minutes: s.minutes == null ? null : Number(s.minutes), moves: rows.length, rows, blocks, createdAt: s.created_at as string }
  }
  const dm = id.match(DAY_ID)
  if (!dm) return null
  const day = dm[1]
  const { data: done } = await svc.from('challenge_progress').select('measurements').eq('enrollment_id', enrollmentId).eq('note', '__daily__').eq('logged_on', day).maybeSingle()
  const meas = done?.measurements as { workout?: boolean; hiit?: boolean } | null
  if (!meas?.workout && !meas?.hiit) return null
  const moves = groupByDay(await setRowsSince(svc, enrollmentId, addDaysISO(day, -1))).get(day) || new Map()
  const rows: HistoryRow[] = []
  const blocks: Block[] = []
  for (const [name, list] of Array.from(moves.entries())) {
    const sets = [...list].sort((a, b) => a.set - b.set)
    rows.push({ name, tag: weightLabel(name), sets: sets.map((x) => ({ lb: x.lb })) })
    blocks.push({ kind: 'exercise', rounds: Math.max(1, Math.min(6, sets.length)), restSec: 60, moves: [{ name, reps: Array(Math.max(1, Math.min(6, sets.length))).fill(10), ...(sets[0]?.lb ? { weightLb: sets[0].lb } : {}) }] })
  }
  if (blocks.length) {
    blocks.unshift({ kind: 'warmup', moves: [], rounds: 1, restSec: 0, lines: ['2 min easy march or walk', '10 arm circles each way', '10 bodyweight squats'] })
    blocks.push({ kind: 'cooldown', moves: [], rounds: 1, restSec: 0, lines: ['Slow walk 1 min', 'Stretch legs 30 sec each', 'Deep breaths'] })
  }
  return { id, date: day, title: meas?.hiit && !meas?.workout ? 'HIIT' : 'Workout', minutes: null, moves: rows.length, rows, blocks }
}

// ---------- doing it again ----------

export interface ReplayCtx {
  location: 'gym' | 'home'
  level: number
  injuries: Injury[]
  person: WeightPerson
  lastWeights: Record<string, number>
  homeWeights: HomeWeights | null
  alwaysSwaps: AlwaysSwaps
}

/** Gear she has where she is today. */
function gearOk(tag: WeightTag | null, ctx: ReplayCtx): boolean {
  if (ctx.location === 'gym' || !tag) return true
  if (tag === 'Machine' || tag === 'Barbell') return false
  if (tag === 'Kettlebell') return ctx.homeWeights === 'both'
  if (tag === 'Dumbbells') return ctx.homeWeights !== 'none'
  return true
}

/** The same workout, ready for the player: newest weights, swaps where needed. */
export function replayBlocks(source: Block[], ctx: ReplayCtx): { blocks: Block[]; swapped: { from: string; to: string }[] } {
  const swapped: { from: string; to: string }[] = []
  const names = source.flatMap((b) => b.moves.map((m) => m.name))
  const blocks = source.map((b): Block => {
    if (b.kind !== 'exercise') return { ...b, moves: [] }
    return {
      ...b,
      moves: b.moves.map((m) => {
        let name = m.name
        for (let i = 0; i < 5 && ctx.alwaysSwaps[name]; i++) name = ctx.alwaysSwaps[name]
        // Timed cardio (treadmill walk, intervals) isn't in the move library — keep it.
        const timed = !!m.seconds && !KNOWN.has(name)
        if (!timed && (!KNOWN.has(name) || !(fitsHere(name, ctx.location, ctx.injuries) || (ctx.location === 'gym' && fitsHere(name, 'home', ctx.injuries))) || !gearOk(weightLabel(name), ctx))) {
          const opts = swapOptionsFor(name, { location: ctx.location, level: ctx.level, injuries: ctx.injuries, exclude: names, why: 'none' })
          const pick = opts.find((o) => gearOk(o.tag, ctx)) || opts[0]
          if (pick) { swapped.push({ from: m.name, to: pick.name }); name = pick.name }
        }
        const base: Move = {
          name, reps: m.reps, seconds: m.seconds, eachSide: m.eachSide,
          cue: name === m.name ? cueOrHowTo(name) : howToFor(name),
          videoUrl: exerciseVideo(name),
          imageUrl: name === m.name ? m.imageUrl : undefined,
        }
        // Her NEWEST weight for this move (or a start weight), never the old one.
        const lb = pickWeight(name, ctx.person, ctx.lastWeights[name] ?? (name === m.name ? m.weightLb : undefined)) ?? undefined
        return withWeight(base, lb)
      }),
    }
  })
  return { blocks, swapped }
}

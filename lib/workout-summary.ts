// ============================================================
// Workout summary (2026-12-13, Asa: "make it look professional… the
// calories have to be a system based off the user information").
//
// Shown after she finishes and whenever she opens a workout in My workouts.
// Every number is hers:
//  - minutes: timed by the player.
//  - calories: MET × her own resting burn per hour × hours trained. Resting
//    burn = Mifflin-St Jeor from HER intake (weight, height, age, sex), the
//    same formula workout-assembly.ts / manual-workout-pdf.ts already use.
//    MET by her level (compendium values for resistance training: light 3.5,
//    moderate 5.0, vigorous 6.0). Hidden when any stat or the time is missing
//    — never a made-up number.
//  - lbs lifted: reps × weight over every set she logged.
//  - vs last time / records: her own earlier sets (workout_set_logs) from
//    before this workout started.
// ============================================================
import { createServiceClient } from './supabase/server'
import { ATOMIC_LIBRARY, type MuscleGroup } from './exercise-library'
import type { HistoryDetail } from './workout-history'

export interface RowDelta { lbUp?: number; record?: boolean }
export interface WorkoutSummary {
  minutes: number | null
  calories: number | null
  lbsLifted: number | null
  records: number
  bestGain: { name: string; lb: number } | null
  deltas: Record<string, RowDelta>
  muscles: string[]          // plain labels, most-worked first
  regions: Set<Region>
}
export type Region = 'legs' | 'core' | 'arms' | 'chest' | 'back' | 'shoulders'

const MET: Record<number, number> = { 1: 3.5, 2: 5.0, 3: 6.0 }

export function restingPerHour(i: { weight_lbs?: unknown; height_in?: unknown; age?: unknown; sex?: unknown } | null): number | null {
  const lb = Number(i?.weight_lbs), inch = Number(i?.height_in), age = Number(i?.age)
  if (!(lb > 60 && lb < 700 && inch > 48 && inch < 90 && age >= 13 && age < 100)) return null
  const base = 10 * lb * 0.453592 + 6.25 * inch * 2.54 - 5 * age
  return (i?.sex === 'male' ? base + 5 : base - 161) / 24
}

export function workoutCalories(perHour: number | null, level: number, minutes: number | null): number | null {
  if (!perHour || !minutes || minutes < 3) return null
  return Math.round((MET[level] ?? MET[2]) * perHour * (minutes / 60))
}

const BY_NAME = new Map(ATOMIC_LIBRARY.map((e) => [e.name, e.muscleGroups]))
const LABEL: Record<MuscleGroup, string> = { glutes: 'Glutes', hamstrings: 'Legs', quads: 'Legs', calves: 'Legs', back: 'Back', shoulders: 'Shoulders', chest: 'Chest', biceps: 'Arms', triceps: 'Arms', core: 'Core', full_body: 'Full body' }
const REGION: Record<MuscleGroup, Region[]> = { glutes: ['legs'], hamstrings: ['legs'], quads: ['legs'], calves: ['legs'], back: ['back'], shoulders: ['shoulders'], chest: ['chest'], biceps: ['arms'], triceps: ['arms'], core: ['core'], full_body: ['legs', 'core', 'arms', 'chest', 'shoulders'] }

export async function buildSummary(enrollmentId: string, w: HistoryDetail, opts: { perHour: number | null; level: number; startedAt?: string | null }): Promise<WorkoutSummary> {
  // Planned reps per move, for sets logged with a weight but no rep count.
  const planned = new Map<string, number>()
  for (const b of w.blocks) for (const m of b.moves) if (!planned.has(m.name)) planned.set(m.name, m.reps[0] || 10)

  let lifted = 0, anyWeight = false
  for (const r of w.rows) for (const s of r.sets) if (s.lb) { anyWeight = true; lifted += s.lb * (s.reps || planned.get(r.name) || 10) }

  // Her earlier weights, from before this workout began.
  const cutoff = opts.startedAt
    ? new Date(new Date(opts.startedAt).getTime() - ((w.minutes || 60) + 30) * 60000).toISOString()
    : `${w.date}T00:00:00Z`
  const names = w.rows.filter((r) => r.sets.some((s) => s.lb)).map((r) => r.name)
  const prior = new Map<string, { lb: number; at: string }[]>()
  if (names.length) {
    const svc = createServiceClient()
    const { data } = await svc.from('workout_set_logs').select('exercise_name, weight_lb, created_at')
      .eq('enrollment_id', enrollmentId).in('exercise_name', names).lt('created_at', cutoff).order('created_at', { ascending: false }).limit(2000)
    for (const x of (data || []) as { exercise_name: string; weight_lb: number | string | null; created_at: string }[]) {
      const lb = Number(x.weight_lb)
      if (!(lb > 0)) continue
      const list = prior.get(x.exercise_name) || []
      list.push({ lb, at: x.created_at })
      prior.set(x.exercise_name, list)
    }
  }

  const deltas: Record<string, RowDelta> = {}
  let records = 0
  let bestGain: WorkoutSummary['bestGain'] = null
  for (const r of w.rows) {
    const top = Math.max(0, ...r.sets.map((s) => s.lb || 0))
    const before = prior.get(r.name)
    if (!top || !before?.length) continue
    const lastDay = before[0].at.slice(0, 10)
    const lastTop = Math.max(...before.filter((p) => p.at.slice(0, 10) === lastDay).map((p) => p.lb))
    const best = Math.max(...before.map((p) => p.lb))
    const d: RowDelta = {}
    if (top > lastTop) d.lbUp = Math.round((top - lastTop) * 10) / 10
    if (top > best) { d.record = true; records++ }
    if (d.lbUp && (!bestGain || d.lbUp > bestGain.lb)) bestGain = { name: r.name, lb: d.lbUp }
    deltas[r.name] = d
  }

  const count = new Map<string, number>()
  const regions = new Set<Region>()
  for (const r of w.rows) for (const g of BY_NAME.get(r.name) || []) {
    count.set(LABEL[g], (count.get(LABEL[g]) || 0) + 1)
    for (const x of REGION[g]) regions.add(x)
  }
  const muscles = Array.from(count.entries()).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 4)

  return {
    minutes: w.minutes,
    calories: workoutCalories(opts.perHour, opts.level, w.minutes),
    lbsLifted: anyWeight ? Math.round(lifted) : null,
    records, bestGain, deltas, muscles, regions,
  }
}

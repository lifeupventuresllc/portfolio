import { redirect } from 'next/navigation'
import { readFavorites } from '@/lib/favorites'
import { buildLiveProgram } from '@/lib/live-program'
import { ensureCurrentPlan } from '@/lib/rebuild-workout'
import { getRestPick } from '@/lib/rest-rule-server'
import { restDayLine, REST_DAY_TITLE } from '@/lib/rest-rule'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import WorkoutPlayer from '@/components/WorkoutPlayer'
import QuickstartWorkout from '@/components/QuickstartWorkout'
import { pickFocusDayIndex, applyProgressiveOverload, type WorkoutProgram, type FocusArea } from '@/lib/workout'
import { generateCardioSession } from '@/lib/cardio-session'
import { generateHiitSession } from '@/lib/hiit'
import type { Level, Injury } from '@/lib/workout-exercises'
import { getApprovedTodayAdjustment } from '@/lib/fos/context'
import { localDateISO, addDaysISO, getTimezone, localHourNumber } from '@/lib/localdate'
import { computeLowFuelToday } from '@/lib/workout-assembly'
import { pickWeight, stepWeight, weightKind } from '@/lib/weight-picker'
import { homeWeightsOf } from '@/lib/weight-tags'
import { buildBlocks, type Block } from '@/lib/workout-blocks'
import { getHistoryDetail, replayBlocks } from '@/lib/workout-history'
import { readAlwaysSwaps } from '@/lib/always-swaps'
import { getLastWeights } from '@/lib/progression'

export const dynamic = 'force-dynamic'

// Real progressive-overload trigger — counts consecutive PAST full weeks
// (not the current, still-in-progress one) where she hit at least ~70% of
// her planned training days, stopping at the first miss. A genuine earned
// streak, computed from her actual logged workout dates, not a guess.
function consistentWeeksStreak(loggedDates: Set<string>, plannedPerWeek: number, todayISO: string, maxWeeks = 8): number {
  if (plannedPerWeek <= 0) return 0
  const threshold = Math.max(2, Math.round(plannedPerWeek * 0.7))
  let streak = 0
  for (let w = 1; w <= maxWeeks; w++) {
    const weekStart = addDaysISO(todayISO, -7 * w)
    let count = 0
    for (let d = 0; d < 7; d++) if (loggedDates.has(addDaysISO(weekStart, d))) count++
    if (count >= threshold) streak++
    else break
  }
  return streak
}

export default async function WorkoutSession({ searchParams }: { searchParams?: { [key: string]: string | string[] | undefined } }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirect=/plan/workout')

  const svc = createServiceClient()
  let { data: enrollment } = await svc
    .from('challenge_enrollments').select('*')
    .eq('user_id', user.id).order('created_at', { ascending: false }).maybeSingle()
  if (!enrollment && user.email) {
    const { data: byEmail } = await svc
      .from('challenge_enrollments').select('*')
      .eq('email', user.email).order('created_at', { ascending: false }).maybeSingle()
    enrollment = byEmail || null
  }
  if (!enrollment) redirect('/plan')

  // Same real bug as /plan/today's "Today, there" (found live, screenshot):
  // "there" only works for an idiomatic "Hey there," never for a vocative
  // "That's done, {name}." — WorkoutPlayer's finish screen needs the same
  // hasRealName gate, not just this page's own copy.
  const hasRealName = !!(enrollment.name || user.email)
  const firstName = (enrollment.name || user.email?.split('@')[0] || 'there').split(' ')[0]
  const today = localDateISO()
  // Nutrition -> workout (Asa's ask: "the two main brains" should connect).
  // Same shared rule as lib/next-action/state.ts's getUserState — this page
  // and the chat/circle must mean the identical thing by "low fuel," not
  // two independently-tuned thresholds.
  const [{ data: workoutPlan }, { data: doneRows }, { data: intake }, todayAdjustment, { data: foodToday }] = await Promise.all([
    svc.from('challenge_workout_plans').select('*').eq('enrollment_id', enrollment.id).eq('week_number', 1).maybeSingle(),
    svc.from('challenge_progress').select('measurements, logged_on').eq('enrollment_id', enrollment.id).eq('note', '__daily__'),
    svc.from('challenge_intake').select('*').eq('enrollment_id', enrollment.id).maybeSingle(),
    getApprovedTodayAdjustment(enrollment.id as string, today),
    svc.from('challenge_food_log').select('calories').eq('enrollment_id', enrollment.id).eq('logged_on', today),
  ])
  const caloriesSoFar = (foodToday || []).reduce((sum, r) => sum + (Number(r.calories) || 0), 0)
  const lowFuelToday = computeLowFuelToday(caloriesSoFar, localHourNumber(getTimezone()))

  if (!workoutPlan?.plan) {
    // Brand-new (no intake yet): her plan starts at the intake, never a
    // generic workout (2026-10-28, Asa).
    if (!enrollment.intake_completed) redirect('/plan/intake')
    // The Sculpt Sessions fast lane — one photo, one question (home or gym),
    // straight into a real beginner-friendly full-body workout. No injury/focus
    // question here (that's Coach Asa's chat path for anything more tailored).
    return <QuickstartWorkout />
  }

  // "Today" = the next day in her week, rotating by how many workouts she's finished.
  // Existing accounts: a week saved by an older engine is rebuilt once from her intake (lib/rebuild-workout.ts).
  let program = (await ensureCurrentPlan(svc, enrollment as { id: string; name?: string | null }, user.id, intake as Record<string, unknown> | null, workoutPlan.plan as WorkoutProgram)) as WorkoutProgram

  // She told the daily check-in she's somewhere different than her stored program's
  // track (e.g. plan says gym, she said home today) — regenerate a TODAY-ONLY session
  // on the track she's actually on, from the same stored intake, without touching her
  // permanent plan. This is the fix for "I said home but still got barbell squats."
  // A freshly-approved injury needs the same TODAY-ONLY regeneration: by the time she
  // lands here, the operator route already wrote it into intake.form_data.injuries
  // (permanent, every future plan honors it too), but today's cached weekly program
  // was generated before that write, so it still needs a fresh pull to reflect it.
  // Available unconditionally — reused below for both the track/injury regeneration
  // path and the cardio-content-swap path.
  const level = (intake?.experience_level === 'advanced' ? 3 : intake?.experience_level === 'intermediate' ? 2 : 1) as Level
  const injuries = (Array.isArray((intake?.form_data as { injuries?: Injury[] } | null)?.injuries)
    ? (intake?.form_data as { injuries?: Injury[] }).injuries! : []) as Injury[]

  const trackOverride = todayAdjustment?.workoutChange?.trackOverride
  // An approved injury override needs no separate branch here anymore — it's
  // already permanently written into intake.form_data.injuries by the time
  // this page loads (see the comment below), and regeneration now always
  // reads that fresh on every visit rather than only on an explicit override.
  // A chat-approved "focus on arms/legs/core today" request — same TODAY-ONLY
  // regeneration mechanism as trackOverride/injuryOverride, not a permanent
  // plan change. Real gap found live: this used to only ever be read from her
  // PERMANENT intake.form_data.focus_area default, so approving a one-off
  // "build me an arm workout" in chat never actually showed an arm-focused
  // session here — the dashboard kept rendering her regular saved program.
  const focusOverride = todayAdjustment?.workoutChange?.focusOverride
  // Real gap found live: this used to only regenerate on an explicit
  // track/injury/focus override, so the DEFAULT case — no override at all,
  // what every visit looks like most of the time — just read the stored
  // plan.plan blob as-is forever. That blob was generated exactly ONCE, at
  // intake time, with weekNumber permanently baked in at 1 — so exercise
  // SELECTION (not which day she's on, which already correctly rotates by
  // completed-workout count below) never actually varied week to week, ever,
  // for as long as she used the app — the opposite of what "Deterministic by
  // weekNumber ... weeks vary" in lib/workout.ts was actually meant to do.
  // Regenerating from her real intake + a real current week number on every
  // visit makes that genuinely true, while a same-day chat override still
  // wins for today specifically via trackOverride/overrideAreas below.
  // Her plan as of right now — the SAME builder My Plan uses (lib/live-program.ts,
  // 2026-11-17), so the moves My Plan lists are the moves she gets here.
  // Real current week (6-week blocks), logged history, favorites, always-swaps;
  // a same-day chat override (track/focus/weight) still wins for today.
  if (intake) {
    program = await buildLiveProgram({
      enrollment: enrollment as { id: string; name?: string | null; created_at?: string | null },
      intake: intake as Record<string, unknown>,
      trackOverride, focusOverride: focusOverride?.length ? focusOverride : undefined,
      weightOverride: todayAdjustment?.workoutChange?.weightOverride, lowFuelToday,
    })
  }

  // Anchor rotation to her PERMANENT plan's day count, not the (possibly track-swapped)
  // program being shown today — her position in the push-pull sequence shouldn't shift
  // just because today's session is on a different track. generateHome/generateGym now
  // always produce matching day counts for the same daysPerWeek, so this is belt-and-suspenders.
  const permanentPlan = workoutPlan.plan as WorkoutProgram
  const numDays = permanentPlan.track === 'home' ? (permanentPlan.home?.days.length || 1) : (permanentPlan.gymDays?.length || 1)
  const completed = (doneRows || []).filter((r) => (r.measurements as { workout?: boolean } | null)?.workout).length
  let startDay = numDays > 0 ? completed % numDays : 0
  // Real progressive overload — see applyProgressiveOverload in lib/workout.ts.
  // Post-process only, applied to whichever program is about to be shown
  // (regenerated-for-today or her stored plan) — never changes which
  // exercises get picked, only the load/duration presented for them.
  const loggedDates = new Set((doneRows || []).filter((r) => (r.measurements as { workout?: boolean } | null)?.workout).map((r) => r.logged_on as string))
  const consistencyWeeks = consistentWeeksStreak(loggedDates, Number(intake?.days_per_week) || 3, localDateISO())
  program = applyProgressiveOverload(program, consistencyWeeks)
  // Real bug found live: focusOverride alone never changes which day comes
  // first in her weekly rotation — a chat-approved "build me an arm
  // workout" saved a real workoutChange and regenerated `program` correctly
  // above, but this page still opened her on her ROTATION-based day
  // (whichever leg/upper/whatever day she was naturally due for), not the
  // day that actually matches what she asked for. "View my updated
  // workout" clicked through fine; what it landed on just wasn't an arm
  // day. Route to the focus-matching day today specifically, same as the
  // track/injury overrides above already do implicitly by regenerating
  // `program` itself.
  // overrideAreas above builds day 0 directly from exactly the requested
  // areas (lib/workout-assembly.ts maps them to FOCUS_MUSCLES and assembles
  // day 0 from that), so it's already the right day by construction — no
  // per-day scoring needed the way a single focusArea used to require.
  if (focusOverride?.length) startDay = 0
  // Real gap found live: a Coach Asa COLD-START build (no account/profile yet,
  // built right in chat) has no fos_adjustment at all, so focusOverride above
  // is never set — "build me a chest and arm workout" got the right content
  // in the chat summary, but tapping through to this actual page still opened
  // on her plain rotation day (day 0 for a fresh plan), not the day matching
  // what she'd just asked for. Only applies before she's completed anything —
  // once she's actually progressing through her week, real rotation takes
  // over same as always; this is purely about her first landing matching
  // what the chat she just came from told her.
  //
  // Real gap found live (beta feedback Priority 1, 2026-08-25): the SAME
  // problem, from a different source — saving a new permanent focus_area
  // via /plan/preferences regenerates the program correctly, but "did it
  // affect my workout?" still showed whatever plain rotation happened to
  // land on (a Full Body day, unrelated to what she'd just picked), since
  // `completed === 0` is false for anyone who's already done even one
  // workout. She just told the app what she wants to focus on — the very
  // next session she opens should reflect that, not "eventually, whenever
  // rotation happens to get there." /plan/preferences redirects here with
  // ?focusUpdated=1 specifically so this one visit jumps to the matching
  // day; every visit after that goes back to normal rotation (real variety
  // across her week is still the point — this isn't "pin every day to one
  // focus forever," just "the change I just asked for should be visible now").
  else if (completed === 0 || searchParams?.focusUpdated === '1') {
    const storedFocusArea = (intake?.form_data as { focus_area?: FocusArea } | null)?.focus_area
    if (storedFocusArea && storedFocusArea !== 'overall') startDay = pickFocusDayIndex(program, storedFocusArea)
  }

  // Rest rule (2026-11-09, lib/rest-rule.ts): a body group worked hard rests
  // ~48h (by level) before it's worked hard again. Skip ahead to the next day
  // whose groups have rested; if none has, today is a rest day (easy cardio +
  // core). A focus she just asked for (chat or preferences) still wins.
  if (!focusOverride?.length && searchParams?.focusUpdated !== '1' && searchParams?.hiit !== '1' && todayAdjustment?.workoutChange?.contentSwap !== 'cardio') {
    const doneToday = (doneRows || []).some((r) => r.logged_on === today && (r.measurements as { workout?: boolean } | null)?.workout)
    const pick = await getRestPick(enrollment.id as string, program, startDay, level, doneToday)
    if (pick?.rest) {
      const offset = completed + startDay
      const line = restDayLine(pick, getTimezone())
      if (program.track === 'home' && program.home) {
        const days = [...program.home.days]
        days[startDay] = { ...generateCardioSession('home', 1, injuries, offset), title: REST_DAY_TITLE, dayNum: days[startDay]?.dayNum ?? startDay + 1 }
        program = { ...program, home: { ...program.home, days } }
      } else if (program.gymDays) {
        const gymDays = [...program.gymDays]
        // Easy on purpose: a rest day is easy cardio (beginner moves) + core, any level.
        const easy = generateCardioSession('gym', 1, injuries, offset)
        gymDays[startDay] = { ...easy, title: REST_DAY_TITLE, dayNum: gymDays[startDay]?.dayNum ?? startDay + 1, cardio: easy.cardio ? { ...easy.cardio, title: 'Easy Cardio', note: `${line} ${easy.cardio.note}` } : easy.cardio }
        program = { ...program, gymDays }
      }
    } else if (pick) startDay = pick.index
  }

  // Coach Asa approved a real cardio/HIIT swap (not just a shorter version of
  // whatever was scheduled) — splice today's slot only, request-scoped, her stored
  // weekly plan is never touched. See lib/cardio-session.ts.
  if (todayAdjustment?.workoutChange?.contentSwap === 'cardio') {
    const offset = completed + startDay
    if (program.track === 'home' && program.home) {
      const days = [...program.home.days]
      days[startDay] = { ...generateCardioSession('home', level, injuries, offset), dayNum: days[startDay]?.dayNum ?? startDay + 1 }
      program = { ...program, home: { ...program.home, days } }
    } else if (program.gymDays) {
      const gymDays = [...program.gymDays]
      gymDays[startDay] = { ...generateCardioSession('gym', level, injuries, offset), dayNum: gymDays[startDay]?.dayNum ?? startDay + 1 }
      program = { ...program, gymDays }
    }
  }

  // HIIT day (2026-11-17, My Plan's "Optional HIIT" on a rest day): today's
  // slot becomes short intervals, today only (lib/hiit.ts).
  if (searchParams?.hiit === '1') {
    const offset = completed + startDay
    if (program.track === 'home' && program.home) {
      const days = [...program.home.days]
      days[startDay] = { ...generateHiitSession('home', level, injuries, offset), dayNum: days[startDay]?.dayNum ?? startDay + 1 }
      program = { ...program, home: { ...program.home, days } }
    } else if (program.gymDays) {
      const gymDays = [...program.gymDays]
      gymDays[startDay] = { ...generateHiitSession('gym', level, injuries, offset), dayNum: gymDays[startDay]?.dayNum ?? startDay + 1 }
      program = { ...program, gymDays }
    }
  }

  // Real gap found live, 2026-09-21 (new-visitor test): quickstart-built plan
  // (marker set by the quickstart route) with no goal answered yet -> the
  // player may ask its one rest-step goal question. Anonymous -> the finish
  // screen may offer "Save my plan" (never shown to real accounts).
  const fd = (intake?.form_data || {}) as { quickstart_built?: boolean; quickstart_goal_answered?: boolean }
  const askQuickstartGoal = !!fd.quickstart_built && !fd.quickstart_goal_answered
  const isGuest = !!user.is_anonymous

  // "Today I'm at: Gym | Home" + "Kettlebell day · Switch" (2026-11-10, Asa) —
  // shown on her first workout screen, today only.
  // The weight to use on every move (2026-11-12, "like Fitbod"): her last
  // logged weight, moved a step when double progression says so; a start
  // weight from her level + body weight the first time (lib/weight-picker.ts).
  const lastWeights = await getLastWeights(enrollment.id as string)
  const person = { level, bodyweightLb: Number(intake?.weight_lbs) || undefined, sex: (intake?.sex === 'male' ? 'male' : 'female') as 'male' | 'female' }
  const weights: Record<string, number> = {}
  const dayCount = program.track === 'home' ? (program.home?.days.length || 0) : (program.gymDays?.length || 0)
  for (let d = 0; d < dayCount; d++) for (const b of buildBlocks(program, d)) for (const m of b.moves) {
    if (m.name in weights) continue
    let w = pickWeight(m.name, person, lastWeights[m.name], program.progression?.[m.name]?.cue)
    // Her last workout felt too hard (lib/gentle-start.ts): one weight lighter today.
    const k = weightKind(m.name)
    if (w && k && program.lighter) w = stepWeight(w, k, -1, m.name)
    if (w) weights[m.name] = w
  }
  program = { ...program, weights }

  const setup = intake ? { where: program.track as 'gym' | 'home', homeWeights: homeWeightsOf(intake.form_data as { home_kettlebells?: boolean } | null) } : undefined
  // What Swap needs to pick safe moves she can do where she is today.
  const swapCtx = { location: program.track as 'gym' | 'home', level, injuries, person }

  // "Do this workout again" (2026-12-13): a past workout's exact moves, her
  // newest weights, and a swap for any move that was removed or doesn't fit
  // her gear where she is today (lib/workout-history.ts).
  let replay: { id: string; title: string; blocks: Block[]; note?: string } | undefined
  const againId = typeof searchParams?.again === 'string' ? searchParams.again : ''
  if (againId) {
    const past = await getHistoryDetail(enrollment.id as string, againId)
    if (past && past.blocks.some((b) => b.kind === 'exercise')) {
      const r = replayBlocks(past.blocks, {
        location: program.track as 'gym' | 'home', level, injuries, person, lastWeights,
        homeWeights: homeWeightsOf(intake?.form_data as { home_kettlebells?: boolean } | null),
        alwaysSwaps: readAlwaysSwaps(intake?.form_data),
      })
      const n = r.swapped.length
      replay = {
        id: past.id, title: past.title, blocks: r.blocks,
        note: n ? `${n} move${n === 1 ? '' : 's'} swapped: ${r.swapped.map((x) => `${x.from} is now ${x.to}`).join('; ')}.` : undefined,
      }
    }
  }

  return (
    // Full screen (2026-10-29): cancels the layout's tab-bar padding, since
    // the tab bar is hidden here.
    <div className="min-h-[100dvh] px-4 pt-0" style={{ background: '#021F16', marginBottom: 'calc(-4.5rem - env(safe-area-inset-bottom))' }}>
      <WorkoutPlayer program={program} firstName={firstName} hasRealName={hasRealName} startDay={startDay} targetMinutes={todayAdjustment?.workoutChange?.toMinutes} askQuickstartGoal={askQuickstartGoal} isGuest={isGuest} setup={setup} hiit={searchParams?.hiit === '1'} favorites={readFavorites(intake?.form_data)} swapCtx={swapCtx} replay={replay} />
      {/* "Training somewhere different today? Tell Coach" now lives in the
          workout's ⋯ menu (2026-10-29: full-screen workout, nothing below it). */}
    </div>
  )
}

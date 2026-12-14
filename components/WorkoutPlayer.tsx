'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Confetti from '@/components/Confetti'
import QuickFeedback from '@/components/QuickFeedback'
import EffortTap from '@/components/EffortTap'
import type { HomeWeights } from '@/lib/weight-tags'
import QuickstartGoalAsk from '@/components/QuickstartGoalAsk'
import WorkoutMusicPlayer from '@/components/WorkoutMusicPlayer'
import RewardDrop from '@/components/RewardDrop'
import WorkoutFlow, { type SwapCtx } from '@/components/WorkoutFlow'
import TodaySetup from '@/components/TodaySetup'
import { dayWeight } from '@/lib/weight-tags'
import { buildBlocks, trimBlocksToTarget, estimateBlocksMinutes, type Block } from '@/lib/workout-blocks'
import ReminderPrompt from '@/components/ReminderPrompt'
import { broadcastRefresh, localTodayISO } from '@/lib/useLiveRefresh'
import { dayLabels } from '@/lib/workout-steps'
import type { WorkoutProgram } from '@/lib/workout'
import { hapticTap } from '@/lib/haptics'
import { unlockAudioContext } from '@/lib/countdown-beep'

export default function WorkoutPlayer({ program, firstName, hasRealName = true, startDay = 0, targetMinutes, askQuickstartGoal = false, isGuest = false, setup, swapCtx, favorites, hiit = false, replay }: {
  program: WorkoutProgram
  firstName: string
  // Real bug found live: "there" (firstName's fallback for a nameless guest
  // account) only works in an idiomatic "Hey there," not the finish screen's
  // vocative "That's done, {name}." — gates whether that name actually
  // renders instead of ever substituting the fallback into a sentence shape
  // it was never written for. Defaults true so every other real caller
  // (there's only the one right now) keeps rendering the name exactly as
  // before without needing to pass this explicitly.
  hasRealName?: boolean
  startDay?: number
  // Set when Coach Asa's chat approved a time-crunch/low-energy/re-entry adjustment
  // for today — genuinely shortens the session instead of just relabeling it.
  targetMinutes?: number
  // Quickstart-built plan whose goal hasn't been answered — may show ONE goal
  // question on a rest step (after the effort question, never over it).
  askQuickstartGoal?: boolean
  // Anonymous guest — finish screen offers "Save my plan" (/plan/save).
  isGuest?: boolean
  // Today I'm at Gym | Home + dumbbell/kettlebell switch (2026-11-10).
  setup?: { where: 'gym' | 'home'; homeWeights: HomeWeights | null }
  swapCtx?: SwapCtx
  favorites?: string[]
  // HIIT day (lib/hiit.ts): saved as hiit, so it counts toward her week but never moves her lifting rotation.
  hiit?: boolean
  // "Do this workout again" (2026-12-13, lib/workout-history.ts): a past
  // workout's exact moves with her newest weights, played instead of today's.
  replay?: { id: string; title: string; blocks: Block[]; note?: string }
}) {
  const router = useRouter()
  const labels = dayLabels(program)
  const clamp = (d: number) => Math.min(Math.max(d, 0), Math.max(labels.length - 1, 0))
  const [dayIdx, setDayIdx] = useState(clamp(startDay))
  const [done, setDone] = useState(false)
  // Asked at most once, after an Easy/Hard tap (never over it).
  const [goalHidden, setGoalHidden] = useState(false)
  const [showGoal, setShowGoal] = useState(false)
  const [saveHidden, setSaveHidden] = useState(false)
  const musicDucked = false
  // 2026-10-29: the day as screens — one exercise (or two back to back) each.
  const blocks = replay ? replay.blocks : (() => { const b = buildBlocks(program, dayIdx); return targetMinutes ? trimBlocksToTarget(b, targetMinutes) : b })()
  const title = (replay?.title || labels[dayIdx] || 'Workout').replace(/^Day \d+:\s*/, '')
  const total = blocks.length
  // Pick up where she left off (2026-11-17): today's workout, same day, same
  // moves → reopen on the screen she was on. Read after mount (no SSR storage).
  const sig = (replay ? `again-${replay.id}:` : `${dayIdx}:`) + blocks.map((b) => b.moves.map((m) => m.name).join('|')).join('/')
  const [resumeAt, setResumeAt] = useState(0)
  useEffect(() => {
    try {
      const at = JSON.parse(localStorage.getItem('luf_workout_at') || 'null') as { date: string; sig: string; bi: number } | null
      if (at && at.date === localTodayISO() && at.sig === sig && at.bi > 0 && at.bi < total) setResumeAt(at.bi)
    } catch { /* ignore */ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Plain words about today, on the warm-up screen (2026-11-17, spec #7 + #9):
  // what she's doing, how long, and why it's easier when it is.
  const nMoves = blocks.filter((b) => b.kind === 'exercise').length
  const intro = replay ? [`Again: ${title}. ${nMoves} moves, about ${estimateBlocksMinutes(blocks)} minutes. Your newest weights are filled in.`, replay.note || ''].filter(Boolean).join(' ') : [
    (program.daysAway ?? 0) >= 5 ? 'Welcome back. No catching up needed.' : '',
    `Today: ${nMoves} moves, about ${estimateBlocksMinutes(blocks)} minutes.`,
    program.lighter ? 'Last one felt too hard, so every weight is one step lighter.'
      : program.gentle && !hiit ? 'Easy start: fewer sets and more rest.' : '',
  ].filter(Boolean).join(' ')
  // Sets she logged this workout, so the finish screen can offer the ones she
  // forgot to tap Done on (2026-11-17, spec #2: "make skipped logs easy to fix").
  const loggedRef = useRef<Set<string>>(new Set())
  // Every set she finished (name, set, reps, weight) → her saved workout history.
  const setsRef = useRef<{ name: string; set: number; reps?: number; lb?: number }[]>([])
  const startedRef = useRef(Date.now())
  const repsFor = (name: string, i: number) => {
    for (const b of blocks) for (const m of b.moves) if (m.name === name) return m.seconds ? undefined : m.reps[Math.min(i, m.reps.length - 1)]
    return undefined
  }
  const logSet = (name: string, set: number, lb?: number) => {
    setsRef.current = [...setsRef.current.filter((x) => !(x.name === name && x.set === set)), { name, set, reps: repsFor(name, set), ...(lb ? { lb } : {}) }]
  }
  const [saved, setSaved] = useState<'saving' | 'saved' | 'failed'>('saving')
  // The saved session's id → "See my summary" opens it (2026-12-13).
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [fixed, setFixed] = useState<Set<string>>(new Set())
  const logForgotten = (m: { name: string; weightLb?: number }, rounds: number) => {
    hapticTap()
    setFixed((x) => new Set(x).add(m.name))
    for (let i = 0; i < rounds; i++) {
      logSet(m.name, i, m.weightLb)
      fetch('/api/plan/workout/set-effort', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exerciseName: m.name, done: true, setIndex: i, weightLb: m.weightLb }),
      }).catch(() => {})
    }
  }
  const forgotten = loggedRef.current.size === 0 ? [] : blocks.filter((b) => b.kind === 'exercise')
    .flatMap((b) => b.moves.filter((m) => !m.seconds && !loggedRef.current.has(m.name)).map((m) => ({ m, rounds: b.rounds })))
    .slice(0, 6)
  const saveStep = (bi: number) => {
    try { localStorage.setItem('luf_workout_at', JSON.stringify({ date: localTodayISO(), sig, bi })) } catch { /* ignore */ }
  }

  // Real bug found live: the countdown beep's AudioContext only ever got
  // created/resumed from inside the countdown's own setInterval tick, never
  // from a direct click — browsers require that resume to happen inside a
  // real user-gesture call stack or they leave it permanently suspended
  // (silent, no error). One tap anywhere on this screen — which happens
  // almost immediately in practice (pause, next, day switch) — unlocks it
  // well before any real countdown needs it.
  useEffect(() => {
    const unlock = () => unlockAudioContext()
    document.addEventListener('pointerdown', unlock, { once: true })
    return () => document.removeEventListener('pointerdown', unlock)
  }, [])

  // finish() fires this save without awaiting it, so the confetti/"that's done"
  // screen never waits on a network round trip. But a fast tap on "Back to my
  // week" could still beat the save to the server — the dashboard's first render
  // reads stale (not-done) data, then a moment later the client re-fetch catches
  // up and it flips to done. Real, reported lag. Fix: await this ref before
  // navigating, not before showing the completion screen — by the time she's
  // read "That's done" the save has almost always already resolved, so this
  // costs nothing in the common case and only actually waits when she's fast.
  const savedRef = useRef<Promise<unknown>>(Promise.resolve())

  function selectDay(d: number) {
    setDayIdx(clamp(d)); setDone(false)
  }
  // Real gap, beta feedback (Priority 12, 2026-08-25): "log a workout at the
  // gym" — no way to mark today done outside this guided flow, e.g. she
  // trained with a real coach at her actual gym instead of following the
  // on-screen player. Reuses finish()'s exact save/streak/celebration path
  // (same daily-log call, same "That's done" screen) — this is a second
  // real entry point into that path, not a second logging mechanism.
  // Two-tap arm (same pattern as FoodLog's delete confirm) since one tap
  // instantly completes today's session with no undo.
  const [confirmElsewhere, setConfirmElsewhere] = useState(false)
  const elsewhereTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  function tapElsewhere() {
    if (elsewhereTimerRef.current) clearTimeout(elsewhereTimerRef.current)
    if (confirmElsewhere) { setConfirmElsewhere(false); finish(); return }
    setConfirmElsewhere(true)
    elsewhereTimerRef.current = setTimeout(() => setConfirmElsewhere(false), 2500)
  }
  function finish() {
    setDone(true)
    hapticTap(30) // one satisfying buzz on the moment she actually finishes
    const today = localTodayISO()
    try {
      localStorage.setItem('luf_workout_progress', JSON.stringify({ date: today, i: total, total, done: true }))
      localStorage.removeItem('luf_workout_at')
      // Pre-mark today's workout celebration so the dashboard shows ✅ without re-confetti.
      localStorage.setItem('luf_celebrated_workout-' + today, '1')
    } catch { /* ignore */ }
    // The done day (streak + week, a redo counts too) and the workout itself
    // for her history. The history save fails quietly before migration 056.
    const minutes = Math.max(1, Math.round((Date.now() - startedRef.current) / 60000))
    const daySave = fetch('/api/plan/daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(hiit ? { hiit: true } : { workout: true }) })
      .then((r) => r.ok).catch(() => false)
    const sessionSave = fetch('/api/plan/workout/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, minutes, blocks, sets: setsRef.current, replayOf: replay?.id }),
    }).then((r) => r.json()).then((j: { id?: string }) => { if (j?.id) setSessionId(j.id) }).catch(() => {})
    daySave.then((ok) => setSaved(ok ? 'saved' : 'failed'))
    savedRef.current = Promise.all([daySave, sessionSave]).finally(() => broadcastRefresh())
  }

  // ---------- Look (2026-10-25, Asa: same simple feel as the new intake) ----------
  // Only the look changed below — every timer, save, effort and skip rule
  // above is exactly as it was.
  const INK = '#EDE7DA', GOLD = '#E5A93C', BG = '#021F16', MUTE = 'rgba(237,231,218,.72)'
  const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
  const MONO = "var(--font-jbmono), 'JetBrains Mono', monospace"
  const pill = { fontFamily: MONO, fontWeight: 700, letterSpacing: '.1em' } as const

  // ---------- Finished ----------
  if (done) {
    return (
      <div className="max-w-md mx-auto text-center nf-screen pt-10 pb-6 flex flex-col items-center" style={{ color: INK }}>
        <Confetti fire={done} />
        {/* Done gets its own color (rewards-plan.md §4): an emerald check
            that pops once, so gold stays "go". */}
        <span className="rw-check w-[72px] h-[72px] rounded-full flex items-center justify-center mb-5">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={BG} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>
        </span>
        <h1 className="nf-head" style={{ margin: 0, fontFamily: HEAD, fontStyle: 'italic', fontWeight: 800, fontSize: 58, lineHeight: 0.88, textTransform: 'uppercase' }}>That&apos;s done{hasRealName ? `, ${firstName}` : ''}.</h1>
        <p className="text-[15px] mt-3 mb-5" style={{ color: MUTE }}>You showed up and you finished. That&apos;s the whole game.</p>
        {/* Her history (2026-12-13): the status line follows the real save result. */}
        <a href={sessionId ? `/plan/workout/history/${sessionId}` : '/plan/workout/history'} className="nf-press w-full flex items-center gap-3 text-left rounded-[22px] px-4 py-3.5 mb-1" style={{ background: '#0A3124', border: '1px solid rgba(30,227,138,.35)', color: INK }}>
          <span className="shrink-0 w-[34px] h-[34px] rounded-full flex items-center justify-center" style={{ background: saved === 'saved' ? '#1EE38A' : 'rgba(237,231,218,.2)' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={BG} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>
          </span>
          <span className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="text-[16px] font-bold">{saved === 'saving' ? 'Saving to My workouts…' : saved === 'saved' ? 'Saved to My workouts ✓' : 'Not saved yet. Check your signal.'}</span>
            <span className="text-[13px] truncate" style={{ color: MUTE }}>Today · {title} · {nMoves} move{nMoves === 1 ? '' : 's'}</span>
            <span className="text-[14px] font-bold" style={{ color: '#FFB21E' }}>{sessionId ? 'See my summary ›' : 'See all my workouts ›'}</span>
          </span>
        </a>
        {/* Reward Drop (rewards-plan.md phase 2): rolled on the server only
            after this workout's save lands — the reward is always on the
            other side of the action. */}
        <RewardDrop saved={savedRef.current} />
        {!hiit && <div className="w-full mt-6"><EffortTap after={savedRef.current} /></div>}
        {forgotten.length > 0 && (
          <div className="w-full mt-6 text-left rounded-[22px] px-4 py-4" style={{ background: 'rgba(237,231,218,.05)', border: '1px solid rgba(237,231,218,.14)' }}>
            <p className="text-[16px] font-bold">Did these too? Tap to log them.</p>
            <div className="flex flex-col gap-2 mt-3">
              {forgotten.map(({ m, rounds }) => (
                <button key={m.name} disabled={fixed.has(m.name)} onClick={() => logForgotten(m, rounds)}
                  className="nf-press flex items-center justify-between gap-3 h-12 rounded-full px-4 text-[15px] font-semibold"
                  style={{ border: `1.5px solid ${fixed.has(m.name) ? '#1EE38A' : 'rgba(237,231,218,.25)'}`, color: INK }}>
                  <span className="truncate">{m.name}</span>
                  <span className="shrink-0" style={{ ...pill, fontSize: 12, color: fixed.has(m.name) ? '#1EE38A' : GOLD }}>{fixed.has(m.name) ? 'LOGGED' : `${rounds} SETS`}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {!isGuest && <div className="w-full mt-6"><ReminderPrompt trigger /></div>}
        {isGuest && !saveHidden && (
          <div className="w-full mt-6 rounded-[22px] px-5 py-5" style={{ background: 'rgba(229,169,60,.12)', border: '1px solid rgba(229,169,60,.4)' }}>
            <p className="text-base font-bold">You did it. Tomorrow&apos;s is made for you.</p>
            <p className="text-sm mt-1 mb-4" style={{ color: MUTE }}>Keep your plan and progress? One tap.</p>
            <a href="/plan/save" className="nf-press flex items-center justify-center w-full h-14 rounded-full uppercase" style={{ ...pill, background: GOLD, color: BG, fontSize: 15 }}>Save my plan</a>
            <button onClick={() => setSaveHidden(true)} className="mt-3 text-xs underline underline-offset-4" style={{ color: 'rgba(237,231,218,.5)' }}>Not now</button>
          </div>
        )}
        <button onClick={() => { savedRef.current.finally(() => router.push('/plan')) }} className="rw-cta nf-press w-full h-16 rounded-full mt-6 uppercase" style={{ ...pill, background: GOLD, color: BG, fontSize: 16 }}>Home</button>
        <QuickFeedback category="workout" context={`${labels[dayIdx]} · day ${dayIdx + 1}`} dark reviewGate emphasize />
      </div>
    )
  }

  const elsewhere = (
    <>
      <span style={{ ...pill, fontSize: 11, color: MUTE }}>TODAY</span>
      {/* 2026-11-14 (Asa): the menu ran off the bottom of the phone — days in two columns so it all fits. */}
      {!replay && <div className="grid grid-cols-2 gap-1">
        {labels.map((l, d) => (
          <button key={d} onClick={() => selectDay(d)} className="w-full text-left px-3 py-2.5 rounded-xl text-[15px] font-medium leading-tight"
            style={{ background: d === dayIdx ? 'rgba(229,169,60,.15)' : 'transparent', color: d === dayIdx ? GOLD : 'rgba(237,231,218,.8)' }}>{l}</button>
        ))}
      </div>}
      {/* Bigger and stacked so it reads mid-workout (2026-11-06 test: text too small). */}
      <div className="flex flex-col items-start gap-0 pt-1 text-[16px]" style={{ color: 'rgba(237,231,218,.85)' }}>
        <button onClick={() => router.push('/plan/workout/week')} className="py-2 underline underline-offset-4">My week</button>
        <a href="/plan/preferences" className="py-2 underline underline-offset-4">Switch Home / Gym</a>
        <a href="/plan/coach" className="py-2 underline underline-offset-4">Training somewhere different? Tell Coach</a>
        <button onClick={tapElsewhere} className="py-2 underline underline-offset-4" style={{ color: confirmElsewhere ? GOLD : undefined }}>{confirmElsewhere ? 'Tap again to confirm' : 'Trained elsewhere?'}</button>
      </div>
    </>
  )

  // 2026-10-29 (Asa's workout-screen spec): one exercise per screen, sets as
  // circles, one Done button (components/WorkoutFlow.tsx). Saving, streak,
  // rewards and the finish screen above are unchanged.
  return (
    <>
      <WorkoutFlow
        key={`${dayIdx}-${resumeAt}`}
        startAt={resumeAt}
        onStep={saveStep}
        calibrate={!!program.gentle && !hiit}
        intro={intro}
        blocks={blocks}
        onFinish={finish}
        onEffort={(names, effort, setIndex) => {
          for (const exerciseName of names) {
            fetch('/api/plan/workout/set-effort', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ exerciseName, effort, setIndex }),
            }).catch(() => {})
          }
          if (askQuickstartGoal && !goalHidden) setShowGoal(true)
        }}
        onSetDone={(names, setIndex, weights) => {
          for (const n of names) { loggedRef.current.add(n); logSet(n, setIndex, weights?.[n]) }
          for (const exerciseName of names) {
            fetch('/api/plan/workout/set-effort', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ exerciseName, done: true, setIndex, weightLb: weights?.[exerciseName] }),
            }).catch(() => {})
          }
        }}
        onProgress={(doneEx, total) => {
          try { localStorage.setItem('luf_workout_progress', JSON.stringify({ date: localTodayISO(), i: doneEx, total, done: false })) } catch { /* ignore */ }
        }}
        onClose={() => { savedRef.current.finally(() => router.push('/plan')) }}
        menu={elsewhere}
        levelLabel={program.levelLabel}
        swapCtx={swapCtx}
        favorites={favorites}
        onFavorite={(name, on) => {
          fetch('/api/plan/workout/favorite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, on }) }).catch(() => {})
        }}
        onAlwaysSwap={(from, to) => {
          fetch('/api/plan/workout/always-swap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }) }).catch(() => {})
        }}
        setup={setup && !replay ? <TodaySetup where={setup.where} homeWeights={setup.homeWeights} weightToday={dayWeight(program.track === 'home' ? program.home?.days[dayIdx] : program.gymDays?.[dayIdx])} /> : undefined}
      />
      {/* Music: one small pill, top right under the menu button, through
          every screen of the workout (stays mounted, so songs don't restart). */}
      <div className="fixed z-30" style={{ top: 'calc(66px + env(safe-area-inset-top))', right: 16 }}>
        <WorkoutMusicPlayer duck={musicDucked} compact />
      </div>
      {showGoal && !goalHidden && (
        <div className="fixed inset-x-4 z-40" style={{ bottom: 'calc(24px + env(safe-area-inset-bottom))' }}>
          <QuickstartGoalAsk onDone={() => setGoalHidden(true)} onSkip={() => setGoalHidden(true)} />
        </div>
      )}
    </>
  )
}

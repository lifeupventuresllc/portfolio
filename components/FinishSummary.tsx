'use client'

import { useEffect, useState } from 'react'
import WorkoutShare from '@/components/WorkoutShare'

// The summary, right on the finish screen (2026-12-15, Asa approved the
// After-Workout mockup: "simple… after the workout"). Loads the same numbers
// as the summary page once her workout is saved; until then shows the
// minutes it already knows.
const INK = '#EDE7DA', MUTE = 'rgba(237,231,218,.55)', LINE = 'rgba(237,231,218,.10)', GOLD = '#E5A93C', BG = '#021F16'
const HEAD = "var(--font-barlow), 'Barlow Condensed', sans-serif"
const cap = { fontSize: 11, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase' as const, color: MUTE }
const fmt = (n: number) => n.toLocaleString('en-US')

type Sum = { id: string; title: string; minutes: number | null; calories: number | null; lbsLifted: number | null; records: number; bestGain: { name: string; lb: number } | null; rows: { name: string; sets: number; reps: number | null; lb: number | null }[] }

export default function FinishSummary({ sessionId, minutes, onHome }: { sessionId: string | null; minutes: number | null; onHome: () => void }) {
  const [s, setS] = useState<Sum | null>(null)
  useEffect(() => {
    if (!sessionId) return
    fetch(`/api/plan/workout/session?id=${encodeURIComponent(sessionId)}`).then((r) => (r.ok ? r.json() : null)).then((j) => j && setS(j)).catch(() => {})
  }, [sessionId])

  const mins = s?.minutes ?? minutes
  const stats = [
    mins ? { value: String(mins), label: 'Minutes' } : null,
    s?.calories ? { value: fmt(s.calories), label: 'Calories' } : null,
    s?.lbsLifted ? { value: fmt(s.lbsLifted), label: 'Lbs lifted' } : null,
  ].filter(Boolean) as { value: string; label: string }[]
  const wins = [
    s?.records ? `${s.records} new record${s.records === 1 ? '' : 's'}` : '',
    s?.bestGain ? `${s.bestGain.name} +${s.bestGain.lb} lb vs last time` : '',
  ].filter(Boolean)
  const shown = (s?.rows || []).slice(0, 2)
  const more = (s?.rows.length || 0) - shown.length

  return (
    <div className="w-full text-left">
      {stats.length > 0 && (
        <div className="grid" style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)`, borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          {stats.map((x, i) => (
            <div key={x.label} style={{ padding: '16px 0', ...(i ? { borderLeft: `1px solid ${LINE}`, paddingLeft: 14 } : {}) }}>
              <span style={{ fontFamily: HEAD, fontStyle: 'italic', fontWeight: 700, fontSize: 36, lineHeight: 1, display: 'block' }}>{x.value}</span>
              <span style={{ ...cap, display: 'block', marginTop: 6 }}>{x.label}</span>
            </div>
          ))}
        </div>
      )}
      {wins.length > 0 && <p style={{ margin: '14px 0 0', fontSize: 14 }}><b style={{ color: GOLD, fontWeight: 600 }}>{wins[0]}</b>{wins[1] ? ` · ${wins[1]}` : ''}</p>}

      {shown.length > 0 && (
        <div style={{ marginTop: 12 }}>
          {shown.map((r) => (
            <div key={r.name} className="flex justify-between" style={{ padding: '12px 0', borderBottom: `1px solid ${LINE}`, fontSize: 14 }}>
              <span className="truncate pr-3">{r.name}</span>
              <span className="shrink-0" style={{ fontSize: 12.5, color: MUTE }}>{[r.sets ? `${r.sets} × ${r.reps ?? '—'}` : '', r.lb ? `${r.lb} lb` : ''].filter(Boolean).join(' · ')}</span>
            </div>
          ))}
          {more > 0 && s && (
            <a href={`/plan/workout/history/${s.id}`} className="flex justify-between" style={{ padding: '12px 0', fontSize: 14, color: INK }}>
              <span>+ {more} more</span><span style={{ fontSize: 12.5, color: MUTE }}>See all ›</span>
            </a>
          )}
        </div>
      )}

      <div className="flex flex-col" style={{ gap: 10, marginTop: 22 }}>
        {sessionId && (
          <a href={`/plan/workout?again=${encodeURIComponent(sessionId)}`} className="nf-press flex items-center justify-center rounded-full" style={{ height: 54, background: INK, color: BG, fontWeight: 600, fontSize: 15 }}>Do this workout again</a>
        )}
        {s && stats.length > 0 && <WorkoutShare title={s.title} stats={[...stats, ...(s.records ? [{ value: String(s.records), label: s.records === 1 ? 'New record' : 'New records', accent: true }] : [])].slice(0, 3)} />}
        <button type="button" onClick={onHome} className="nf-press block w-full text-center" style={{ marginTop: 6, padding: '8px 0', fontSize: 14, fontWeight: 600, color: GOLD, background: 'none', border: 0 }}>Back to Home</button>
      </div>
    </div>
  )
}

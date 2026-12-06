// Spreads a batch of posts across the coming days/weeks per a platform's cadence,
// so a bulk upload never double-books a slot. Pure function — no I/O, easy to
// reason about and hand-verify against the cadence config in content_settings.

export type PlatformCadence = { per_week: number; times: string[] }
export type Cadence = Record<string, PlatformCadence>

// Even day-offsets within a 7-day week for a given weekly frequency, e.g.
// per_week=3 -> [0, 2, 5] (roughly every 2-3 days), per_week=7 -> every day.
function weekOffsets(perWeek: number): number[] {
  const n = Math.max(1, Math.min(7, Math.round(perWeek)))
  const offsets = new Set<number>()
  for (let i = 0; i < n; i++) offsets.add(Math.round((i * 7) / n))
  return Array.from(offsets).sort((a, b) => a - b)
}

function atTime(date: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10) || 0)
  const d = new Date(date)
  d.setHours(h, m, 0, 0)
  return d
}

// `from` defaults to tomorrow — a bulk upload never lands same-day.
export function nextSlots(platform: string, count: number, cadence: Cadence, from?: Date): Date[] {
  const config = cadence[platform] || { per_week: 7, times: ['09:00'] }
  const times = config.times.length ? config.times : ['09:00']
  const offsets = weekOffsets(config.per_week)

  const start = from ? new Date(from) : new Date()
  if (!from) start.setDate(start.getDate() + 1)
  start.setHours(0, 0, 0, 0)

  const slots: Date[] = []
  for (let week = 0; slots.length < count && week < 52; week++) {
    for (const offset of offsets) {
      for (const time of times) {
        if (slots.length >= count) break
        const day = new Date(start)
        day.setDate(day.getDate() + week * 7 + offset)
        slots.push(atTime(day, time))
      }
    }
  }
  return slots.slice(0, count)
}

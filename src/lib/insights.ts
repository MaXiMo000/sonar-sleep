// Streaks and week-over-week trends from saved nights.
import type { Night } from '../sonar/night.ts'

type Stats = { nights: number; eventsPerHour: number | null; rate: number | null }

const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Local calendar day a night belongs to: one that starts after midnight counts for the evening before. */
export const nightKey = (startedAt: string | number) => dateKey(new Date(new Date(startedAt).getTime() - 12 * 3600_000))

function stats(nights: Night[]): Stats {
  const eph = nights.map((n) => n.summary.eventsPerHour).filter((v): v is number => v !== null)
  const rates = nights.map((n) => n.summary.rate?.avg).filter((v): v is number => v !== undefined)
  const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null)
  return { nights: nights.length, eventsPerHour: avg(eph), rate: avg(rates) }
}

export function insights(nights: Night[], now = Date.now()) {
  const keys = new Set(nights.map((n) => nightKey(n.startedAt)))
  // Count back from the current night; if it isn't recorded yet (it's daytime), start from the one before.
  const day = new Date(now - 12 * 3600_000)
  if (!keys.has(dateKey(day))) day.setDate(day.getDate() - 1)
  let streak = 0
  for (; keys.has(dateKey(day)); day.setDate(day.getDate() - 1)) streak++
  const age = (n: Night) => (now - new Date(n.startedAt).getTime()) / 864e5
  const rated = nights.filter((n) => n.summary.eventsPerHour !== null)
  const best = rated.length ? rated.reduce((a, b) => (b.summary.eventsPerHour! < a.summary.eventsPerHour! ? b : a)) : null
  return {
    streak,
    best,
    thisWeek: stats(nights.filter((n) => age(n) < 7)),
    lastWeek: stats(nights.filter((n) => age(n) >= 7 && age(n) < 14)),
  }
}

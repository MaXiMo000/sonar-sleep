import type { Summary } from '../sonar/night.ts'

const W = 1000, H = 170, TOP = 22, BOTTOM = 140
const MIN_R = 6, MAX_R = 30

/** Breathing rate across the night with events, movement and untracked time. */
export function Timeline({ summary, moves, startedAt, minutes }: { summary: Summary; moves: [number, number][]; startedAt: string; minutes: number }) {
  const total = Math.max(1, minutes)
  const x = (min: number) => (min / total) * W
  const y = (r: number) => BOTTOM - ((Math.max(MIN_R, Math.min(MAX_R, r)) - MIN_R) / (MAX_R - MIN_R)) * (BOTTOM - TOP)
  let d = ''
  summary.perMinute.forEach((r, i) => {
    if (r === null) return
    d += `${d && summary.perMinute[i - 1] != null ? 'L' : 'M'}${x(i + 0.5).toFixed(1)},${y(r).toFixed(1)}`
  })
  const start = new Date(startedAt)
  const hours: { x: number; label: string }[] = []
  const first = new Date(start)
  first.setMinutes(0, 0, 0)
  for (let t = first.getTime() + 3600_000; t < start.getTime() + total * 60_000; t += 3600_000)
    hours.push({ x: x((t - start.getTime()) / 60_000), label: new Date(t).toLocaleTimeString([], { hour: 'numeric' }) })
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  return (
    <div className="timeline">
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Breathing rate through the night">
      {[10, 15, 20, 25].map((r) => (
        <line key={r} x1="0" x2={W} y1={y(r)} y2={y(r)} className="tl-grid" vectorEffect="non-scaling-stroke" />
      ))}
      {moves.map(([t, dur], i) => (
        <rect key={i} x={x(t / 60)} width={Math.max(2, x(dur / 60))} y={TOP} height={BOTTOM - TOP} className="tl-move" />
      ))}
      {summary.perMinute.map((r, i) => (r === null ? <rect key={i} x={x(i)} width={x(1) + 0.5} y={BOTTOM} height="6" className="tl-gap" /> : null))}
      <path d={d} className="tl-rate" vectorEffect="non-scaling-stroke" />
      {summary.events.map((e, i) => (
        <rect key={i} x={x(e.t / 60)} width={Math.max(3, x(e.dur / 60))} y="4" height="12" rx="2" className={`tl-event ${e.kind}`} />
      ))}
    </svg>
      {[10, 15, 20, 25].map((r) => (
        <span key={r} className="tl-label" style={{ left: 4, top: pct(y(r) - 16, H) }}>{r}</span>
      ))}
      {hours.map((h) => (
        <span key={h.x} className="tl-label tl-hour" style={{ left: pct(h.x, W), bottom: 0 }}>{h.label}</span>
      ))}
    </div>
  )
}

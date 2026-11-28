import { useMemo } from 'react'
import { envelope, type NightEvent } from '../sonar/night.ts'
import { theme, useCanvas } from './canvas.ts'

const WIN_S = 5 // one point per 5 s of breathing depth
const ROW_S = 600 // one ridge per 10 minutes

/** The night as stacked ridges of breathing depth, one per 10 minutes. Pauses show as amber dips. */
export function Ridgeline({ wave, events, startedAt }: { wave: Float32Array; events: NightEvent[]; startedAt: string }) {
  const perRow = ROW_S / WIN_S
  const { env, scale, flagged } = useMemo(() => {
    const env = envelope(wave, WIN_S)
    const sorted = Array.from(env).filter(Number.isFinite).sort((a, b) => a - b)
    const flagged = new Uint8Array(env.length)
    for (const e of events) flagged.fill(1, Math.floor(e.t / WIN_S), Math.ceil((e.t + e.dur) / WIN_S))
    return { env, scale: sorted[Math.floor(sorted.length * 0.95)] || 1, flagged }
  }, [wave, events])
  const rows = Math.max(1, Math.ceil(env.length / perRow))
  const ref = useCanvas((ctx, w, h) => {
    const { surface: bg, accent, warn, faint } = theme()
    const left = 46, right = 4, top = 30
    const gap = (h - top - 8) / rows
    const amp = gap * 2.6
    const x = (k: number) => left + (k / (perRow - 1)) * (w - left - right)
    const start = new Date(startedAt).getTime()
    ctx.font = '10px Inter Variable, system-ui'
    ctx.lineJoin = 'round'
    for (let r = 0; r < rows; r++) {
      const base = top + r * gap
      const pts: (number | null)[] = []
      for (let k = 0; k < perRow; k++) {
        const v = env[r * perRow + k]
        pts.push(v === undefined || !Number.isFinite(v) ? null : base - Math.min(1.3, v / scale) * amp)
      }
      // occlude the ridges behind this one
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.moveTo(x(0), base)
      pts.forEach((y, k) => ctx.lineTo(x(k), y ?? base))
      ctx.lineTo(x(perRow - 1), base)
      ctx.closePath()
      ctx.fill()
      for (const pass of [0, 1]) {
        ctx.strokeStyle = pass ? warn : accent
        ctx.lineWidth = pass ? 2 : 1.25
        ctx.beginPath()
        let pen = false
        pts.forEach((y, k) => {
          const draw = y !== null && (!pass || flagged[r * perRow + k] || flagged[r * perRow + k + 1])
          if (!draw) { pen = false; return }
          if (pen) ctx.lineTo(x(k), y!); else ctx.moveTo(x(k), y!)
          pen = true
        })
        ctx.stroke()
      }
      // Label the ridge that contains each whole hour.
      const rowStart = start + r * ROW_S * 1000
      const hour = new Date(rowStart)
      if (hour.getTime() % 60_000 || hour.getMinutes()) hour.setMinutes(60, 0, 0) // next local whole hour
      if (hour.getTime() < rowStart + ROW_S * 1000) {
        ctx.fillStyle = faint
        ctx.fillText(hour.toLocaleTimeString([], { hour: 'numeric' }), 0, base + 3)
      }
    }
  }, [env, scale, flagged, startedAt])
  return (
    <canvas
      ref={ref}
      className="ridgeline"
      style={{ height: 40 + rows * 9 }}
      role="img"
      aria-label={`Breathing depth through the night, one ridge per 10 minutes; ${events.length} events highlighted`}
    />
  )
}

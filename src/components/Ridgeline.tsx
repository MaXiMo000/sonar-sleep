import type { NightEvent } from '../sonar/night.ts'
import { WAVE_FS } from '../sonar/night.ts'
import { cssVar, useCanvas } from './canvas.ts'

const WIN_S = 5 // one point per 5 s of breathing depth
const ROW_S = 600 // one ridge per 10 minutes

/** Breathing depth over 5 s windows (peak-to-peak estimate); NaN where not measured. */
function envelope(wave: Float32Array) {
  const per = WIN_S * WAVE_FS
  const out = new Float32Array(Math.ceil(wave.length / per))
  for (let k = 0; k < out.length; k++) {
    let s = 0, s2 = 0, c = 0
    for (let i = k * per; i < Math.min(wave.length, (k + 1) * per); i++) {
      if (!Number.isFinite(wave[i])) continue
      s += wave[i]; s2 += wave[i] * wave[i]; c++
    }
    out[k] = c < per / 2 ? NaN : 2 * Math.SQRT2 * Math.sqrt(Math.max(0, s2 / c - (s / c) ** 2))
  }
  return out
}

/** The night as stacked ridges of breathing depth, one per 10 minutes. Pauses show as amber dips. */
export function Ridgeline({ wave, events, startedAt }: { wave: Float32Array; events: NightEvent[]; startedAt: string }) {
  const env = envelope(wave)
  const perRow = ROW_S / WIN_S
  const rows = Math.max(1, Math.ceil(env.length / perRow))
  const ref = useCanvas((ctx, w, h) => {
    const bg = cssVar('--surface'), accent = cssVar('--accent'), warn = cssVar('--warn'), faint = cssVar('--faint')
    const sorted = Array.from(env).filter(Number.isFinite).sort((a, b) => a - b)
    const scale = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] || 1 : 1
    const flagged = new Uint8Array(env.length)
    for (const e of events) flagged.fill(1, Math.floor(e.t / WIN_S), Math.ceil((e.t + e.dur) / WIN_S))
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
  }, [wave, events, startedAt])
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

import { useMemo } from 'react'
import { envelope, type NightEvent } from '../sonar/night.ts'
import { theme, useCanvas } from './canvas.ts'

const WIN_S = 5 // one point per 5 s of breathing depth
const ROW_S = 600 // one ridge per 10 minutes
const PER_ROW = ROW_S / WIN_S

export type RidgeData = { env: Float32Array; scale: number; flagged: Uint8Array; rows: number; start: number }
type Box = { x: number; y: number; w: number; h: number }
type Colors = { bg: string; line: string; event: string; label: string }

/** Breathing depth per window, its 95th-percentile scale, and which windows are inside dips. */
export function ridgeData(wave: Float32Array, events: NightEvent[], startedAt: string): RidgeData {
  const env = envelope(wave, WIN_S)
  const sorted = Array.from(env).filter(Number.isFinite).sort((a, b) => a - b)
  const flagged = new Uint8Array(env.length)
  for (const e of events) flagged.fill(1, Math.floor(e.t / WIN_S), Math.ceil((e.t + e.dur) / WIN_S))
  return {
    env,
    scale: sorted[Math.floor(sorted.length * 0.95)] || 1,
    flagged,
    rows: Math.max(1, Math.ceil(env.length / PER_ROW)),
    start: new Date(startedAt).getTime(),
  }
}

/**
 * Draws the night as stacked ridges of breathing depth, one per 10 minutes,
 * dips in the event colour. Shared by the report chart and the share poster.
 */
export function drawRidges(ctx: CanvasRenderingContext2D, box: Box, d: RidgeData, c: Colors, labelPx: number) {
  const left = box.x + labelPx * 4.6
  const right = box.x + box.w
  const gap = (box.h - labelPx * 3) / d.rows
  const amp = gap * 2.6
  const x = (k: number) => left + (k / (PER_ROW - 1)) * (right - left)
  ctx.font = `${labelPx}px Inter Variable, system-ui`
  ctx.lineJoin = 'round'
  for (let r = 0; r < d.rows; r++) {
    const base = box.y + labelPx * 3 + r * gap
    const pts: (number | null)[] = []
    for (let k = 0; k < PER_ROW; k++) {
      const v = d.env[r * PER_ROW + k]
      pts.push(v === undefined || !Number.isFinite(v) ? null : base - Math.min(1.3, v / d.scale) * amp)
    }
    // Occlude the ridges behind this one.
    ctx.fillStyle = c.bg
    ctx.beginPath()
    ctx.moveTo(x(0), base)
    pts.forEach((y, k) => ctx.lineTo(x(k), y ?? base))
    ctx.lineTo(x(PER_ROW - 1), base)
    ctx.closePath()
    ctx.fill()
    for (const events of [false, true]) {
      ctx.strokeStyle = events ? c.event : c.line
      ctx.lineWidth = (events ? 2 : 1.25) * (labelPx / 10)
      ctx.beginPath()
      let pen = false
      pts.forEach((y, k) => {
        const i = r * PER_ROW + k
        const draw = y !== null && (!events || d.flagged[i] || d.flagged[i + 1])
        if (!draw) { pen = false; return }
        if (pen) ctx.lineTo(x(k), y!); else ctx.moveTo(x(k), y!)
        pen = true
      })
      ctx.stroke()
    }
    // Label the ridge that contains each whole local hour.
    const rowStart = d.start + r * ROW_S * 1000
    const hour = new Date(rowStart)
    if (hour.getTime() % 60_000 || hour.getMinutes()) hour.setMinutes(60, 0, 0)
    if (hour.getTime() < rowStart + ROW_S * 1000) {
      ctx.fillStyle = c.label
      ctx.fillText(hour.toLocaleTimeString([], { hour: 'numeric' }), box.x, base + labelPx * 0.3)
    }
  }
}

export function Ridgeline({ wave, events, startedAt }: { wave: Float32Array; events: NightEvent[]; startedAt: string }) {
  const data = useMemo(() => ridgeData(wave, events, startedAt), [wave, events, startedAt])
  const ref = useCanvas((ctx, w, h) => {
    const t = theme()
    drawRidges(ctx, { x: 0, y: 0, w: w - 4, h: h - 8 }, data, { bg: t.surface, line: t.accent, event: t.warn, label: t.faint }, 10)
  }, [data])
  return (
    <canvas
      ref={ref}
      className="ridgeline"
      style={{ height: 40 + data.rows * 9 }}
      role="img"
      aria-label={`Breathing depth through the night, one ridge per 10 minutes; ${events.length} ${events.length === 1 ? 'dip' : 'dips'} highlighted`}
    />
  )
}

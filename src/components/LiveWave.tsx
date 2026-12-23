import { useEffect, useRef } from 'react'
import type { Store } from '../lib/store.ts'
import { live } from '../session.ts'
import type { Sample } from '../sonar/dsp.ts'
import { theme, useCanvas } from './canvas.ts'

const SECONDS = 30

/** Scrolling chest-displacement trace from the live tracker. */
export function LiveWave({ source = live }: { source?: Store<Sample | null> }) {
  const buf = useRef<{ t: number; mm: number | null; moving: boolean }[]>([])
  useEffect(
    () =>
      source.subscribe(() => {
        const s = source.get()
        if (!s) return
        buf.current.push({ t: s.t, mm: s.mm, moving: s.moving })
        while (buf.current.length && buf.current[0].t < s.t - SECONDS) buf.current.shift()
      }),
    [source],
  )
  const ref = useCanvas((ctx, w, h) => {
    const pts = buf.current
    const mid = h / 2
    const { line, accent, faint, surface } = theme()
    ctx.strokeStyle = line
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke()
    if (pts.length < 2) return
    const tEnd = pts[pts.length - 1].t
    let peak = 3
    for (const p of pts) if (p.mm !== null) peak = Math.max(peak, Math.abs(p.mm))
    const y = (mm: number) => mid - (mm / (peak * 1.15)) * (h / 2)
    const x = (t: number) => w - ((tEnd - t) / SECONDS) * w
    ctx.lineWidth = 2.5
    ctx.lineJoin = 'round'
    ctx.strokeStyle = accent
    ctx.shadowColor = accent
    ctx.shadowBlur = 10
    ctx.beginPath()
    let pen = false
    for (const p of pts) {
      if (p.mm === null) { pen = false; continue }
      if (!pen) ctx.moveTo(x(p.t), y(p.mm)); else ctx.lineTo(x(p.t), y(p.mm))
      pen = true
    }
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.font = '11px Inter Variable, system-ui'
    // Labels on a backing, so a trace running under them stays readable.
    const label = (text: string, x: number, y: number) => {
      ctx.fillStyle = surface
      ctx.fillRect(x - 3, y - 11, ctx.measureText(text).width + 6, 15)
      ctx.fillStyle = faint
      ctx.fillText(text, x, y)
    }
    label(`±${peak.toFixed(1)} mm`, 6, 14)
    label(`${SECONDS} s`, w - 30, h - 6)
  }, [], true)
  return <canvas ref={ref} className="livewave" role="img" aria-label="Live breathing waveform" />
}

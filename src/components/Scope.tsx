import type { Store } from '../lib/store.ts'
import { live } from '../session.ts'
import type { Sample } from '../sonar/dsp.ts'
import { theme, useCanvas } from './canvas.ts'

const RANGE_M = 1.6

/** Sonar fan: the phone at the bottom, motion echoes as glowing arcs, the tracked chest as a blip. */
export function Scope({ metersPerBin, source = live }: { metersPerBin: number; source?: Store<Sample | null> }) {
  const ref = useCanvas((ctx, w, h) => {
    const s = source.get()
    const { accent, line, faint: muted, text } = theme()
    const cx = w / 2, cy = h - 12, R = Math.min(h - 28, w / 2 - 8)
    const a0 = Math.PI * 1.15, a1 = Math.PI * 1.85
    const rOf = (m: number) => (m / RANGE_M) * R
    ctx.lineWidth = 1
    ctx.font = '11px Inter Variable, system-ui'
    for (const m of [0.5, 1, 1.5]) {
      ctx.strokeStyle = line
      ctx.beginPath(); ctx.arc(cx, cy, rOf(m), a0, a1); ctx.stroke()
      ctx.fillStyle = muted
      ctx.fillText(`${m} m`, cx + Math.cos(a1) * rOf(m) + 4, cy + Math.sin(a1) * rOf(m) + 4)
    }
    // sweep
    const t = performance.now() / 1000
    const sweep = a0 + ((t * 0.45) % 1) * (a1 - a0)
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R)
    g.addColorStop(0, 'transparent'); g.addColorStop(1, accent + '22')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, sweep - 0.25, sweep); ctx.closePath(); ctx.fill()
    if (s) {
      for (let i = 2; i < s.profile.length; i++) {
        const v = s.profile[i]
        if (v < 0.05) continue
        ctx.strokeStyle = accent
        ctx.globalAlpha = Math.min(1, v) * (i === s.tracked ? 1 : 0.55)
        ctx.lineWidth = i === s.tracked ? 4 : 2.5
        ctx.beginPath(); ctx.arc(cx, cy, rOf(i * metersPerBin), a0 + 0.04, a1 - 0.04); ctx.stroke()
      }
      ctx.globalAlpha = 1
      if (s.tracked > 0) {
        const r = rOf(s.tracked * metersPerBin)
        const pulse = 5 + 2 * Math.sin(t * 4)
        ctx.fillStyle = accent
        ctx.shadowColor = accent; ctx.shadowBlur = 16
        ctx.beginPath(); ctx.arc(cx, cy - r, pulse, 0, Math.PI * 2); ctx.fill()
        ctx.shadowBlur = 0
      }
    }
    ctx.fillStyle = text
    ctx.beginPath(); ctx.roundRect(cx - 7, cy - 4, 14, 8, 2); ctx.fill()
  }, [metersPerBin], true)
  return <canvas ref={ref} className="scope" role="img" aria-label="Sonar view showing where movement is detected" />
}

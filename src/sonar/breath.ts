// Guided breathing: paced patterns and how closely real breathing follows them.

export type Pattern = { id: string; name: string; about: string; inhale: number; hold: number; exhale: number; rest: number }

export const PATTERNS: Pattern[] = [
  { id: 'calm', name: 'Calm', about: 'In 4, out 6. Slows you down.', inhale: 4, hold: 0, exhale: 6, rest: 0 },
  { id: 'box', name: 'Box', about: 'In, hold, out, hold. 4 each.', inhale: 4, hold: 4, exhale: 4, rest: 4 },
  { id: '478', name: '4-7-8', about: 'In 4, hold 7, out 8. For sleep.', inhale: 4, hold: 7, exhale: 8, rest: 0 },
]

export const cycleSeconds = (p: Pattern) => p.inhale + p.hold + p.exhale + p.rest

export type Phase = 'in' | 'hold' | 'out' | 'rest'

/** Target lung fullness 0..1 at time t, the current phase, and seconds left in it. */
export function guide(p: Pattern, t: number): { level: number; phase: Phase; left: number } {
  let s = t % cycleSeconds(p)
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x)
  if (s < p.inhale) return { level: ease(s / p.inhale), phase: 'in', left: p.inhale - s }
  s -= p.inhale
  if (s < p.hold) return { level: 1, phase: 'hold', left: p.hold - s }
  s -= p.hold
  if (s < p.exhale) return { level: 1 - ease(s / p.exhale), phase: 'out', left: p.exhale - s }
  s -= p.exhale
  return { level: 0, phase: 'rest', left: p.rest - s }
}

/**
 * 0–100: how closely measured chest movement follows the guide. Best
 * correlation over a reaction delay of up to `maxLag` samples. The sign is
 * ignored because the sonar cannot tell toward-phone from away-from-phone.
 */
export function followScore(measured: number[], target: number[], maxLag: number): number | null {
  if (measured.length < 2 * maxLag + 10) return null
  let best = 0
  for (let lag = 0; lag <= maxLag; lag++) {
    const n = measured.length - lag
    let ma = 0, mb = 0
    for (let i = 0; i < n; i++) { ma += measured[i + lag]; mb += target[i] }
    ma /= n; mb /= n
    let sab = 0, saa = 0, sbb = 0
    for (let i = 0; i < n; i++) {
      const a = measured[i + lag] - ma, b = target[i] - mb
      sab += a * b; saa += a * a; sbb += b * b
    }
    if (saa > 0 && sbb > 0) best = Math.max(best, Math.abs(sab) / Math.sqrt(saa * sbb))
  }
  return Math.round(best * 100)
}

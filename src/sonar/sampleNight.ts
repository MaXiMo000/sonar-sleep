// Synthetic nights: breathing traces with known content. The tests check the
// night analysis on them, and the app's sample nights are made from them.
import { analyze, encodeWave, toIntervals, WAVE_FS, type Night } from './night.ts'

/**
 * A synthetic night at 4 Hz: breathing that wanders in rate (9–20/min, around
 * 14) and depth over tens of minutes, varies breath to breath, sensor noise,
 * and a 15–40 s movement every 25–55 minutes. Each movement is a new sleeping
 * position, which changes how much of the breathing the sonar sees (×0.55–1.8).
 */
export function syntheticNight(seed: number, hours: number) {
  let s = seed
  const uniform = () => (s = (s * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
  const fs = WAVE_FS
  // Unit-variance random wander with a time constant of `tauS` seconds.
  const wander = (x: number, tauS: number) => x - x / (tauS * fs) + Math.sqrt(2 / (tauS * fs)) * gauss()
  const n = Math.round(hours * 3600 * fs)
  const wave = new Float32Array(n)
  const moving = new Uint8Array(n)
  let rateX = 0, depthX = 0, phase = 0, breath = 1, posture = 1, moveLeft = 0
  let nextMove = (25 + 30 * uniform()) * 60 * fs
  for (let i = 0; i < n; i++) {
    if (i >= nextMove && !moveLeft) moveLeft = Math.round((15 + 25 * uniform()) * fs)
    if (moveLeft) {
      moving[i] = 1
      wave[i] = NaN
      if (--moveLeft === 0) {
        nextMove = i + (25 + 30 * uniform()) * 60 * fs
        posture = Math.min(1.8, Math.max(0.55, posture * Math.exp(0.35 * gauss())))
      }
      continue
    }
    rateX = wander(rateX, 600)
    depthX = wander(depthX, 1200)
    phase += (2 * Math.PI * Math.min(20, Math.max(9, 14 + 1.5 * rateX))) / 60 / fs
    if (phase > 2 * Math.PI) {
      phase -= 2 * Math.PI
      breath = Math.exp(0.12 * gauss())
    }
    wave[i] = 3 * Math.exp(0.2 * depthX) * posture * breath * Math.sin(phase) + 0.1 * gauss()
  }
  return { wave, moving }
}

/**
 * Plants dips (`depth` is the share of breathing removed) 4 minutes after the
 * end of each of the first movements, clear of the next one. Returns them with
 * their start times in seconds.
 */
export function plantDips(wave: Float32Array, moving: Uint8Array, dips: { dur: number; depth: number }[]) {
  const ends = [...moving.keys()].filter((i) => moving[i] && !moving[i + 1])
  const placed = dips.map((d, k) => ({ ...d, t: ends[k] / WAVE_FS + 240 }))
  for (const d of placed) for (let i = d.t * WAVE_FS; i < (d.t + d.dur) * WAVE_FS; i++) wave[i] *= 1 - d.depth
  return placed
}

/** How many sample nights the app shows: three weeks. */
export const SAMPLE_NIGHTS = 21

/** The made-up night `daysAgo` nights before `now`, as the app stores a night: 6.5–8.5 hours, up to six dips. */
export function sampleNight(daysAgo: number, now: number): Night {
  const seed = 101 + daysAgo
  const hours = 6.5 + (seed % 9) / 4
  const { wave, moving } = syntheticNight(seed, hours)
  plantDips(wave, moving, Array.from({ length: (daysAgo * 5) % 7 }, (_, k) => ({ dur: 15 + ((seed + 7 * k) % 31), depth: k % 3 === 2 ? 0.85 : 0.55 })))
  const start = new Date(now)
  start.setDate(start.getDate() - daysAgo)
  start.setHours(22, 15 + ((seed * 13) % 90), 0, 0)
  return {
    version: 1,
    id: `sample-${daysAgo}`,
    startedAt: start.toISOString(),
    endedAt: new Date(start.getTime() + hours * 3600e3).toISOString(),
    wave: encodeWave(wave),
    moves: toIntervals(moving),
    summary: analyze(wave, moving),
  }
}

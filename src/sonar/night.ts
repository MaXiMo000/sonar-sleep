// Night recording and offline analysis: turns the live tracker output into a
// compact 4 Hz breathing trace, then measures breathing rate and dips in
// breathing depth. These are the app's own measures, not clinical scoring.

import { autocorrPeak, type Sample } from './dsp.ts'

export const WAVE_FS = 4
const NO_SIGNAL = -32768

/**
 * A dip: breathing depth at least 30% below the minutes before, for 10–120 s.
 * `pause` marks a deep dip, 70% or more (the name is kept for stored nights).
 */
export type NightEvent = { t: number; dur: number; kind: 'pause' | 'shallow' }

export type Summary = {
  /** Seconds with a usable breathing trace. */
  tracked: number
  rate: { avg: number; min: number; max: number } | null
  /** Breaths per minute for each minute of the night (null = not measured). */
  perMinute: (number | null)[]
  events: NightEvent[]
  /** Dips per tracked hour. */
  eventsPerHour: number | null
  /** Longest dip in seconds. */
  longest: number
  /** Minutes with body movement. */
  restless: number
}

export type Night = {
  version: 1
  id: string
  startedAt: string
  endedAt: string
  /** Breathing trace at WAVE_FS, Int16 in 0.01 mm, base64. */
  wave: string
  /** Movement as [startSecond, durationSeconds]. */
  moves: [number, number][]
  summary: Summary
}

const EMPTY_SUMMARY: Summary = { tracked: 0, rate: null, perMinute: [], events: [], eventsPerHour: null, longest: 0, restless: 0 }

/** Collects tracker samples into fixed 0.25 s bins keyed by wall-clock time. */
export class Recorder {
  readonly startMs: number
  private sum: number[] = []
  private cnt: number[] = []
  private mov: number[] = []

  constructor(startMs: number) {
    this.startMs = startMs
  }

  add(nowMs: number, s: Sample) {
    const idx = Math.floor(((nowMs - this.startMs) / 1000) * WAVE_FS)
    if (idx < 0) return
    while (this.sum.length <= idx) { this.sum.push(0); this.cnt.push(0); this.mov.push(0) }
    if (s.mm !== null) { this.sum[idx] += s.mm; this.cnt[idx]++ }
    if (s.moving) this.mov[idx] = 1
  }

  get seconds() {
    return this.sum.length / WAVE_FS
  }

  wave(): Float32Array {
    return Float32Array.from(this.sum, (v, i) => (this.cnt[i] ? v / this.cnt[i] : NaN))
  }

  moving(): Uint8Array {
    return Uint8Array.from(this.mov)
  }

  /** The night so far. Checkpoints skip the analysis; `withSummary` adds it on recovery. */
  toNight(id: string, endMs: number, summarize = true): Night {
    const wave = this.wave()
    const moving = this.moving()
    return {
      version: 1,
      id,
      startedAt: new Date(this.startMs).toISOString(),
      endedAt: new Date(endMs).toISOString(),
      wave: encodeWave(wave),
      moves: toIntervals(moving),
      summary: summarize ? analyze(wave, moving) : EMPTY_SUMMARY,
    }
  }
}

export function encodeWave(w: Float32Array): string {
  const a = Int16Array.from(w, (v) => (Number.isFinite(v) ? Math.max(-32767, Math.min(32767, Math.round(v * 100))) : NO_SIGNAL))
  const bytes = new Uint8Array(a.buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function decodeWave(b64: string): Float32Array {
  const s = atob(b64)
  const bytes = new Uint8Array(s.length & ~1)
  for (let i = 0; i < bytes.length; i++) bytes[i] = s.charCodeAt(i)
  return Float32Array.from(new Int16Array(bytes.buffer), (v) => (v === NO_SIGNAL ? NaN : v / 100))
}

export function toIntervals(flags: Uint8Array): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue
    let j = i
    while (j < flags.length && flags[j]) j++
    out.push([i / WAVE_FS, (j - i) / WAVE_FS])
    i = j
  }
  return out
}

function fromIntervals(moves: [number, number][], length: number): Uint8Array {
  const out = new Uint8Array(length)
  for (const [t, d] of moves) out.fill(1, Math.round(t * WAVE_FS), Math.min(length, Math.round((t + d) * WAVE_FS)))
  return out
}

/** Recomputes a night's summary from its stored trace (used for checkpoints recovered after a crash). */
export function withSummary(n: Night): Night {
  const wave = decodeWave(n.wave)
  return { ...n, summary: analyze(wave, fromIntervals(n.moves, wave.length)) }
}

/** Breathing depth (peak-to-peak estimate, 2√2·std) per `winS`-second window; NaN where under half measured. */
export function envelope(wave: Float32Array, winS: number, fs = WAVE_FS): Float32Array {
  const per = Math.round(winS * fs)
  const out = new Float32Array(Math.ceil(wave.length / per))
  for (let k = 0; k < out.length; k++) {
    let s = 0, s2 = 0, c = 0
    for (let i = k * per; i < Math.min(wave.length, (k + 1) * per); i++) {
      if (!Number.isFinite(wave[i])) continue
      s += wave[i]
      s2 += wave[i] * wave[i]
      c++
    }
    out[k] = c < per / 2 ? NaN : 2 * Math.SQRT2 * Math.sqrt(Math.max(0, s2 / c - (s / c) ** 2))
  }
  return out
}

/**
 * Finds dips where breathing amplitude drops ≥30% below the preceding
 * 2-minute baseline for 10–120 s. A drop to under 30% of baseline is marked
 * as a deep dip (`pause`). Longer drops are treated as the sleeper leaving
 * the bed, not as a dip.
 */
export function analyze(wave: Float32Array, moving: Uint8Array, fs = WAVE_FS): Summary {
  const n = wave.length
  const valid = (i: number) => Number.isFinite(wave[i]) && !moving[i]

  // Breathing amplitude: rolling peak-to-peak estimate (2√2 · std) over 5 s.
  const half = Math.round(fs * 2.5)
  const ps = new Float64Array(n + 1), ps2 = new Float64Array(n + 1), pc = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) {
    const v = valid(i) ? wave[i] : 0
    ps[i + 1] = ps[i] + v
    ps2[i + 1] = ps2[i] + v * v
    pc[i + 1] = pc[i] + (valid(i) ? 1 : 0)
  }
  const amp = new Float64Array(n).fill(NaN)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1)
    const c = pc[b] - pc[a]
    if (!valid(i) || c < 0.6 * (b - a)) continue
    const mean = (ps[b] - ps[a]) / c
    amp[i] = 2 * Math.SQRT2 * Math.sqrt(Math.max(0, (ps2[b] - ps2[a]) / c - mean * mean))
  }

  // Baseline: median amplitude over [t-120 s, t-10 s], refreshed every 5 s. It never reaches back
  // past a movement or a 10 s gap in tracking: turning over changes how much breathing the sonar sees.
  const step = fs * 5
  const base = new Float64Array(n).fill(NaN)
  const window = new Float64Array(110 * fs) // typed-array sort: several times faster than an array with a comparator
  let settled = 0, scanned = 0, gap = 0
  for (let blk = 0; blk < n; blk += step) {
    for (; scanned < blk; scanned++) {
      gap = Number.isFinite(wave[scanned]) ? 0 : gap + 1
      if (moving[scanned] || gap >= 10 * fs) settled = scanned + 1
    }
    let c = 0
    for (let j = Math.max(settled, blk - 120 * fs); j < blk - 10 * fs; j++) if (Number.isFinite(amp[j])) window[c++] = amp[j]
    if (c >= 30 * fs) base.fill(window.subarray(0, c).sort()[c >> 1], blk, Math.min(n, blk + step))
  }

  const events: NightEvent[] = []
  let start = -1, sumR = 0, cntR = 0, recover = 0
  const close = (end: number) => {
    const dur = (end - start) / fs
    if (dur >= 10 && dur <= 120) events.push({ t: start / fs, dur: Math.round(dur), kind: sumR / cntR < 0.3 ? 'pause' : 'shallow' })
    start = -1
  }
  for (let i = 0; i < n; i++) {
    const r = amp[i] / base[i]
    if (start < 0) {
      if (r < 0.7) { start = i; sumR = r; cntR = 1; recover = 0 }
      continue
    }
    if (!Number.isFinite(r)) { close(i); continue }
    if (r >= 0.7) {
      if (++recover >= 2 * fs) close(i - recover + 1)
    } else {
      recover = 0; sumR += r; cntR++
    }
  }
  if (start >= 0) close(n)

  const perMinute: (number | null)[] = []
  const restlessSet = new Set<number>()
  for (let i = 0; i < n; i++) if (moving[i]) restlessSet.add(Math.floor(i / (60 * fs)))
  for (let m = 0; m * 60 * fs < n; m++) {
    const a = m * 60 * fs, b = Math.min(n, a + 60 * fs)
    let c = 0, mean = 0
    for (let i = a; i < b; i++) if (valid(i)) { c++; mean += wave[i] }
    if (b - a < 30 * fs || c < 0.75 * (b - a)) { perMinute.push(null); continue }
    mean /= c
    const seg = Array.from({ length: b - a }, (_, j) => (valid(a + j) ? wave[a + j] - mean : 0))
    const pk = autocorrPeak(seg, Math.round(fs * 1.5), Math.round(fs * 10))
    perMinute.push(pk && pk.r >= 0.5 ? Math.round((600 * fs) / pk.lag) / 10 : null)
  }

  let tracked = 0
  for (let i = 0; i < n; i++) if (Number.isFinite(wave[i])) tracked++
  tracked = Math.round(tracked / fs)
  const rates = perMinute.filter((r): r is number => r !== null)
  return {
    tracked,
    rate: rates.length
      ? { avg: Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10, min: Math.min(...rates), max: Math.max(...rates) }
      : null,
    perMinute,
    events,
    eventsPerHour: tracked >= 1800 ? Math.round((events.length / (tracked / 3600)) * 10) / 10 : null,
    longest: events.reduce((a, e) => Math.max(a, e.dur), 0),
    restless: restlessSet.size,
  }
}

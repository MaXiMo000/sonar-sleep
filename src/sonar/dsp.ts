// Ultrasonic FMCW sonar: chirp design, dechirp + FFT range profiles, and
// slow-time breathing tracking. Plain TypeScript so it runs in the browser
// and in Node tests alike.

export const SPEED_OF_SOUND = 343

export type Band = { sampleRate: number; n: number; f0: number; f1: number }

export function makeBand(sampleRate: number, n = 1024): Band {
  return { sampleRate, n, f0: 18000, f1: Math.min(22000, sampleRate / 2 - 1000) }
}

/** Range bins covering one full chirp period of delay. */
const binCount = (b: Band) => Math.floor(((b.f1 - b.f0) * b.n) / b.sampleRate)
export const metersPerBin = (b: Band) => SPEED_OF_SOUND / (2 * (b.f1 - b.f0))
const wavelength = (b: Band) => SPEED_OF_SOUND / ((b.f0 + b.f1) / 2)

/** Chirp phase at time t (seconds) inside one period. */
export function chirpPhase(b: Band, t: number): number {
  const k = ((b.f1 - b.f0) * b.sampleRate) / b.n
  return 2 * Math.PI * (b.f0 * t + 0.5 * k * t * t)
}

/** 10% Tukey taper so the wrap between periods does not click. */
export function taper(b: Band, t: number): number {
  const T = b.n / b.sampleRate
  const edge = 0.05 * T
  if (t < edge) return 0.5 - 0.5 * Math.cos((Math.PI * t) / edge)
  if (t > T - edge) return 0.5 - 0.5 * Math.cos((Math.PI * (T - t)) / edge)
  return 1
}

/** One period of the transmitted chirp, played on repeat by the audio worklet. */
export function txTable(b: Band): Float32Array {
  const out = new Float32Array(b.n)
  for (let i = 0; i < b.n; i++) {
    const t = i / b.sampleRate
    out[i] = taper(b, t) * Math.cos(chirpPhase(b, t))
  }
  return out
}

/** In-place iterative radix-2 FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t
      t = im[i]; im[i] = im[j]; im[j] = t
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let j = 0; j < half; j++) {
        const a = i + j
        const b = a + half
        const br = re[b] * cr - im[b] * ci
        const bi = re[b] * ci + im[b] * cr
        re[b] = re[a] - br
        im[b] = im[a] - bi
        re[a] += br
        im[a] += bi
        const t = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = t
      }
    }
  }
}

/**
 * Turns one received frame (aligned to the transmit period) into a complex
 * range profile. Mixing with exp(+j·phase) puts every echo delay at a
 * positive beat frequency, so bins 0..k-1 cover the whole period of delay
 * (circularly, since the chirp repeats) and the aliased sum term lands in
 * the negative bins we ignore.
 */
export class RangeProfiler {
  readonly band: Band
  readonly k: number
  private refRe: Float64Array
  private refIm: Float64Array
  private re: Float64Array
  private im: Float64Array

  constructor(band: Band) {
    this.band = band
    this.k = binCount(band)
    const n = band.n
    this.refRe = new Float64Array(n)
    this.refIm = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n) // Hann
      const p = chirpPhase(band, i / band.sampleRate)
      this.refRe[i] = (w * Math.cos(p)) / n
      this.refIm[i] = (w * Math.sin(p)) / n
    }
    this.re = new Float64Array(n)
    this.im = new Float64Array(n)
  }

  process(frame: Float32Array): { re: Float64Array; im: Float64Array } {
    const { re, im, refRe, refIm } = this
    for (let i = 0; i < re.length; i++) {
      re[i] = frame[i] * refRe[i]
      im[i] = frame[i] * refIm[i]
    }
    fft(re, im)
    return { re: re.slice(0, this.k), im: im.slice(0, this.k) }
  }
}

/**
 * Strongest periodic lag in [lagMin, lagMax] by normalised autocorrelation.
 * Takes the first peak within 80% of the best one so a 2x period never wins
 * over the true one. Returns a sub-sample lag via parabolic interpolation.
 */
export function autocorrPeak(x: ArrayLike<number>, lagMin: number, lagMax: number): { lag: number; r: number } | null {
  const n = x.length
  lagMax = Math.min(lagMax, Math.floor(n / 2))
  if (lagMax <= lagMin + 1) return null
  const r = new Float64Array(lagMax + 2)
  for (let l = Math.max(1, lagMin - 1); l <= lagMax + 1; l++) {
    let s = 0, a = 0, b = 0
    for (let i = 0; i + l < n; i++) {
      s += x[i] * x[i + l]
      a += x[i] * x[i]
      b += x[i + l] * x[i + l]
    }
    r[l] = a > 0 && b > 0 ? s / Math.sqrt(a * b) : 0
  }
  const peaks: number[] = []
  for (let l = lagMin; l <= lagMax; l++) if (r[l] > 0 && r[l] >= r[l - 1] && r[l] >= r[l + 1]) peaks.push(l)
  if (!peaks.length) return null
  const best = Math.max(...peaks.map((l) => r[l]))
  const l = peaks.find((p) => r[p] >= 0.8 * best)!
  const den = r[l - 1] - 2 * r[l] + r[l + 1]
  const shift = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (r[l - 1] - r[l + 1])) / den)) : 0
  return { lag: l + shift, r: r[l] }
}

/**
 * Removes the best-fit straight line in place and returns the remaining
 * energy. Slow drifts (e.g. clock drift moving sidelobes) are ramps, not
 * breathing, and would otherwise look periodic to the autocorrelation.
 */
function detrend(p: Float64Array): number {
  const n = p.length
  const mid = (n - 1) / 2
  let sy = 0, sxy = 0, sxx = 0
  for (let j = 0; j < n; j++) { sy += p[j]; sxy += (j - mid) * p[j]; sxx += (j - mid) ** 2 }
  const mean = sy / n, slope = sxx ? sxy / sxx : 0
  let v = 0
  for (let j = 0; j < n; j++) { p[j] -= mean + slope * (j - mid); v += p[j] * p[j] }
  return v
}

/** Least-squares (Kasa) circle fit; null when the points do not pin down a circle. */
function fitCircle(xs: ArrayLike<number>, ys: ArrayLike<number>): { cx: number; cy: number; r: number } | null {
  const n = xs.length
  if (n < 8) return null
  let mx = 0, my = 0
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i] }
  mx /= n; my /= n
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0
  for (let i = 0; i < n; i++) {
    const u = xs[i] - mx, v = ys[i] - my
    suu += u * u; svv += v * v; suv += u * v
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u
  }
  const det = suu * svv - suv * suv
  // A short arc (or a still target) gives a near-singular system.
  if (det <= 1e-12 * (suu + svv) ** 2) return null
  const a = 0.5 * (suuu + suvv)
  const b = 0.5 * (svvv + svuu)
  const uc = (a * svv - b * suv) / det
  const vc = (b * suu - a * suv) / det
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n)
  let err = 0
  for (let i = 0; i < n; i++) err += (Math.hypot(xs[i] - mx - uc, ys[i] - my - vc) - r) ** 2
  const spread = Math.sqrt((suu + svv) / n)
  if (Math.sqrt(err / n) > 0.3 * r || spread < 0.15 * r) return null
  return { cx: uc + mx, cy: vc + my, r }
}

export type Sample = {
  /** Seconds of audio processed. */
  t: number
  /** Detrended chest displacement in millimetres; null while calibrating. */
  mm: number | null
  /** Breaths per minute over the last 30 s, null when not confident. */
  rate: number | null
  /** 0..1 confidence that a breathing rhythm is present. */
  quality: number
  /** Metres from the phone to the tracked chest. */
  distance: number | null
  moving: boolean
  /** Strength of the speaker-to-mic path; near zero means the chirp is not playing. */
  echo: number
  /** Motion energy per range bin starting at the phone, normalised to 0..1. */
  profile: Float32Array
  /** Index into profile of the tracked bin, or -1. */
  tracked: number
}

const MAX_RANGE_M = 1.6

/** Slow-time tracker: finds the breathing reflector and follows its phase. */
export class Tracker {
  readonly fs: number
  private band: Band
  private k: number
  private decim: number
  private lambdaMm: number
  private maxOff: number
  private w: number
  // averaging of fast-time frames
  private accRe: Float64Array
  private accIm: Float64Array
  private accN = 0
  // per-bin history ring (k bins × w samples)
  private hRe: Float64Array
  private hIm: Float64Array
  private pos = 0
  private filled = 0
  private n = 0
  private magEma: Float64Array
  private motionEma: Float64Array
  private prevRe: Float64Array
  private prevIm: Float64Array
  private direct = 0
  private switchAt = 0
  // movement detection
  private mHist: Float64Array
  private mMedian = 0
  private movingUntil = -1
  // tracked bin state
  private sel = -1
  private center: { cx: number; cy: number } | null = null
  private lastAngle = 0
  private cum = 0
  private raw: Float64Array
  private mmHist: Float64Array
  private rate: number | null = null
  private quality = 0

  constructor(band: Band, decim = 5) {
    this.band = band
    this.k = binCount(band)
    this.decim = decim
    this.fs = band.sampleRate / band.n / decim
    this.lambdaMm = wavelength(band) * 1000
    this.maxOff = Math.min(this.k - 1, Math.round(MAX_RANGE_M / metersPerBin(band)))
    this.w = Math.round(this.fs * 30)
    this.accRe = new Float64Array(this.k)
    this.accIm = new Float64Array(this.k)
    this.hRe = new Float64Array(this.k * this.w)
    this.hIm = new Float64Array(this.k * this.w)
    this.magEma = new Float64Array(this.k)
    this.motionEma = new Float64Array(this.k)
    this.prevRe = new Float64Array(this.k)
    this.prevIm = new Float64Array(this.k)
    this.mHist = new Float64Array(Math.round(this.fs * 60))
    this.raw = new Float64Array(Math.round(this.fs * 8))
    this.mmHist = new Float64Array(this.w)
  }

  private bin(off: number) {
    return (this.direct + off) % this.k
  }

  /** Last `len` samples of a bin, oldest first. */
  private series(bin: number, len: number) {
    const xs = new Float64Array(len), ys = new Float64Array(len)
    for (let i = 0; i < len; i++) {
      const p = (this.pos - len + i + this.w) % this.w
      xs[i] = this.hRe[bin * this.w + p]
      ys[i] = this.hIm[bin * this.w + p]
    }
    return { xs, ys }
  }

  push(re: Float64Array, im: Float64Array): Sample | null {
    for (let b = 0; b < this.k; b++) { this.accRe[b] += re[b]; this.accIm[b] += im[b] }
    if (++this.accN < this.decim) return null
    const zr = this.accRe.map((v) => v / this.decim)
    const zi = this.accIm.map((v) => v / this.decim)
    this.accRe.fill(0); this.accIm.fill(0); this.accN = 0
    const fs = this.fs
    const i = this.n++

    // Direct (speaker-to-mic) path = strongest bin. Clock drift walks it across
    // bins; the margin stops near-equal neighbours from trading places on noise.
    let d = 0
    for (let b = 0; b < this.k; b++) {
      this.magEma[b] += 0.05 * (Math.hypot(zr[b], zi[b]) - this.magEma[b])
      if (this.magEma[b] > this.magEma[d]) d = b
    }
    const switched = d !== this.direct && this.magEma[d] > 1.3 * this.magEma[this.direct]
    if (switched) {
      // Every echo moved with it, so the tracked offset still points at the chest.
      this.direct = d
      this.switchAt = i
      this.center = null
    }
    const echo = this.magEma[this.direct]

    // Measure every echo's phase relative to the direct path. Clock drift and
    // jitter rotate all echoes together, so this cancels most of it.
    // shortcut: a small rotation that grows with range remains, so tracking
    // holds up to ~0.5 ppm of speaker/mic clock drift (built-in hardware shares
    // one clock, 0 ppm); for external audio, estimate the drift from the direct
    // path's bin motion and resample the frames.
    const dm = Math.hypot(zr[this.direct], zi[this.direct]) || 1
    const ur = zr[this.direct] / dm, ui = zi[this.direct] / dm
    for (let b = 0; b < this.k; b++) {
      const r = zr[b] * ur + zi[b] * ui
      zi[b] = zi[b] * ur - zr[b] * ui
      zr[b] = r
      this.hRe[b * this.w + this.pos] = zr[b]
      this.hIm[b * this.w + this.pos] = zi[b]
    }
    this.pos = (this.pos + 1) % this.w
    this.filled = Math.min(this.w, this.filled + 1)
    // Samples since the reference last changed; older history is not comparable.
    const steady = Math.min(this.filled, i - this.switchAt + 1)
    if (switched) { this.prevRe.set(zr); this.prevIm.set(zi) }

    // Movement: sudden broadband change across the candidate bins.
    let m = 0
    for (let off = 2; off <= this.maxOff; off++) {
      const b = this.bin(off)
      const dm = (zr[b] - this.prevRe[b]) ** 2 + (zi[b] - this.prevIm[b]) ** 2
      m += dm
      this.motionEma[b] += 0.1 * (Math.sqrt(dm) - this.motionEma[b])
    }
    this.prevRe.set(zr); this.prevIm.set(zi)
    this.mHist[i % this.mHist.length] = m
    if (i % Math.round(fs) === 0) {
      const h = Array.from(this.mHist.subarray(0, Math.min(i + 1, this.mHist.length))).sort((a, b) => a - b)
      this.mMedian = h[h.length >> 1]
    }
    if (i > fs * 5 && i > 1 && m > 40 * this.mMedian && this.mMedian > 0) {
      this.movingUntil = i + Math.round(fs * 3)
      this.center = null // the scene changed; refit
    }
    const moving = i <= this.movingUntil

    if (steady >= fs * 10 && (i % Math.round(fs * 3) === 0 || this.sel < 0)) this.select(steady)
    if (this.sel >= 0 && !moving && steady >= fs * 6 && (i % Math.round(fs * 3) === 0 || !this.center)) this.refit(steady)

    let mm: number | null = null
    if (this.sel >= 0 && this.center) {
      const b = this.bin(this.sel)
      const ang = Math.atan2(zi[b] - this.center.cy, zr[b] - this.center.cx)
      let da = ang - this.lastAngle
      da -= 2 * Math.PI * Math.round(da / (2 * Math.PI))
      this.lastAngle = ang
      this.cum += da
      const rawMm = (this.cum * this.lambdaMm) / (4 * Math.PI)
      this.raw[i % this.raw.length] = rawMm
      const cnt = Math.min(i + 1, this.raw.length)
      let mean = 0
      for (let j = 0; j < cnt; j++) mean += this.raw[j]
      mm = rawMm - mean / cnt
    }
    this.mmHist[i % this.w] = mm ?? 0

    if (i % Math.round(fs) === 0) {
      const series = Array.from({ length: this.w }, (_, j) => this.mmHist[(i + 1 + j) % this.w])
      const pk = mm === null ? null : autocorrPeak(series, Math.round(fs * 1.5), Math.round(fs * 10))
      this.quality = pk ? Math.max(0, pk.r) : 0
      this.rate = pk && pk.r >= 0.5 ? (60 * fs) / pk.lag : null
    }

    const profile = new Float32Array(this.maxOff + 1)
    let peak = 0
    for (let off = 2; off <= this.maxOff; off++) peak = Math.max(peak, this.motionEma[this.bin(off)])
    if (peak > 0) for (let off = 2; off <= this.maxOff; off++) profile[off] = this.motionEma[this.bin(off)] / peak

    return {
      t: i / fs,
      mm,
      rate: this.rate,
      quality: this.quality,
      distance: this.sel >= 0 ? this.sel * metersPerBin(this.band) : null,
      moving,
      echo,
      profile,
      tracked: this.sel,
    }
  }

  /** Picks the range bin with the strongest periodic motion in the breathing band. */
  private select(steady: number) {
    const len = Math.min(steady, Math.round(this.fs * 20))
    let best = -1, bestScore = 0, curScore = 0
    for (let off = 2; off <= this.maxOff; off++) {
      const { xs, ys } = this.series(this.bin(off), len)
      let mx = 0, my = 0
      for (let j = 0; j < len; j++) { mx += xs[j]; my += ys[j] }
      mx /= len; my /= len
      let sxx = 0, syy = 0, sxy = 0
      for (let j = 0; j < len; j++) {
        const u = xs[j] - mx, v = ys[j] - my
        sxx += u * u; syy += v * v; sxy += u * v
      }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy)
      const c = Math.cos(th), s = Math.sin(th)
      const p = new Float64Array(len)
      for (let j = 0; j < len; j++) p[j] = (xs[j] - mx) * c + (ys[j] - my) * s
      const v = detrend(p)
      const pk = autocorrPeak(p, Math.round(this.fs * 1.5), Math.round(this.fs * 10))
      const score = (v / len) * Math.max(0, pk?.r ?? 0) ** 2
      if (off === this.sel) curScore = score
      if (score > bestScore) { bestScore = score; best = off }
    }
    if (best >= 0 && best !== this.sel && (this.sel < 0 || bestScore > 1.5 * curScore)) {
      this.sel = best
      this.center = null
    }
  }

  private refit(steady: number) {
    const len = Math.min(steady, Math.round(this.fs * 20))
    const b = this.bin(this.sel)
    const { xs, ys } = this.series(b, len)
    const c = fitCircle(xs, ys)
    if (!c) return
    this.center = { cx: c.cx, cy: c.cy }
    // Keep the displacement continuous across a new centre.
    const last = (this.pos - 1 + this.w) % this.w
    this.lastAngle = Math.atan2(this.hIm[b * this.w + last] - c.cy, this.hRe[b * this.w + last] - c.cx)
  }
}

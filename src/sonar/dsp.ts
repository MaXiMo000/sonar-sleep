// Ultrasonic FMCW sonar: chirp design, dechirp + FFT range profiles, and
// slow-time breathing tracking. Plain TypeScript so it runs in the browser
// and in Node tests alike.

export const SPEED_OF_SOUND = 343

export type Band = { sampleRate: number; n: number; f0: number; f1: number }

/** A 4 kHz sweep starting at f0 (18 kHz is inaudible to most adults), kept below Nyquist. */
export function makeBand(sampleRate: number, n = 1024, f0 = 18000): Band {
  return { sampleRate, n, f0, f1: Math.min(f0 + 4000, sampleRate / 2 - 1000) }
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
 * (circularly, since the chirp repeats). An arrival just before the cut has a
 * negative delay and lands in the top bins (n-1, n-2…); the aliased sum term
 * lands lower in the negative half, clear of both.
 */
class RangeProfiler {
  readonly band: Band
  readonly k: number
  /** The latest frame's full spectrum, overwritten by the next `process`. */
  readonly re: Float64Array
  readonly im: Float64Array
  private refRe: Float64Array
  private refIm: Float64Array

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

  process(frame: Float32Array) {
    const { re, im, refRe, refIm } = this
    for (let i = 0; i < re.length; i++) {
      re[i] = frame[i] * refRe[i]
      im[i] = frame[i] * refIm[i]
    }
    fft(re, im)
  }
}

/**
 * Loudness of a raw audio frame in 1 kHz bands from `fromHz` up to `toHz`, in
 * dB relative to full scale. Shows how much of the chirp a phone's speaker and
 * microphone actually pass.
 */
export function bandLevels(frame: Float32Array, sampleRate: number, fromHz = 15000, toHz = 24000): { hz: number; db: number }[] {
  const n = frame.length
  const re = new Float64Array(n), im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = frame[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
  fft(re, im)
  const out: { hz: number; db: number }[] = []
  for (let hz = fromHz; hz < Math.min(toHz, sampleRate / 2); hz += 1000) {
    let p = 0
    const a = Math.round((hz * n) / sampleRate), b = Math.round(((hz + 1000) * n) / sampleRate)
    for (let k = a; k < b; k++) p += re[k] * re[k] + im[k] * im[k]
    // A full-scale sine through a Hann window carries 3n²/32 in its positive-frequency bins: that is 0 dB.
    out.push({ hz, db: Math.round(10 * Math.log10(p / ((3 * n * n) / 32) + 1e-12)) })
  }
  return out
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
  /** Typical background level across the range bins (same units as echo). */
  noise: number
  /** Audio-stack jumps (dropped or inserted blocks) absorbed so far. */
  glitches: number
  /** Motion energy per range bin starting at the phone, normalised to 0..1. */
  profile: Float32Array
  /** Index into profile of the tracked bin, or -1. */
  tracked: number
}

const MAX_RANGE_M = 1.6
/** Bin where the direct path is held, leaving room to see it peak on both sides. */
const DIRECT_BIN = 2

/**
 * Slow-time tracker: finds the breathing reflector and follows its phase.
 *
 * Incoming audio is cut into frames that start where the direct
 * speaker-to-mic sound arrives, not where the speaker started playing. Every
 * echo then sits at a fixed delay from the frame start, so dropped or inserted
 * audio blocks and speaker/mic clock drift (common on phones) change nothing
 * the tracker sees. The cut point follows the direct path sample by sample.
 */
export class Tracker {
  readonly fs: number
  private band: Band
  private k: number
  private decim: number
  private lambdaMm: number
  private maxOff: number
  private w: number
  private samplesPerBin: number
  private profiler: RangeProfiler
  // incoming audio stream and where the next frame starts (absolute sample indices)
  private ring: Float32Array
  private received = 0
  private cut = 0
  private frame: Float32Array
  private glitches = -1 // the first lock-on is not a glitch
  private afterGlitch = false
  // averaging of fast-time frames: accN frames elapsed, accValid of them usable
  private accRe: Float64Array
  private accIm: Float64Array
  private accN = 0
  private accValid = 0
  private held = false
  private echo = 0
  private noise = 0
  // per-offset history ring (offsets × w samples)
  private hRe: Float64Array
  private hIm: Float64Array
  private pos = 0
  private filled = 0
  private n = 0
  private motionEma: Float64Array
  private prevRe: Float64Array
  private prevIm: Float64Array
  // movement detection
  private mHist: Float64Array
  private mMedian = 0
  private spike = false
  private movingUntil = -1
  // tracked offset state
  private sel = -1
  private center: { cx: number; cy: number } | null = null
  private lastAngle = 0
  private cum = 0
  private raw: Float64Array
  private rawN = 0
  private mmHist: Float64Array
  // Scratch reused every frame, sample or second, so steady tracking allocates nothing per frame.
  private mags: Float64Array
  private zr: Float64Array
  private zi: Float64Array
  private mSorted: Float64Array
  private rateSeries: Float64Array
  private sx: Float64Array
  private sy: Float64Array
  private sp: Float64Array
  private rate: number | null = null
  private quality = 0

  constructor(band: Band, decim = 5) {
    this.band = band
    this.k = binCount(band)
    this.decim = decim
    this.fs = band.sampleRate / band.n / decim
    this.lambdaMm = wavelength(band) * 1000
    this.maxOff = Math.min(this.k - DIRECT_BIN - 1, Math.round(MAX_RANGE_M / metersPerBin(band)))
    this.w = Math.round(this.fs * 30)
    this.samplesPerBin = band.sampleRate / (band.f1 - band.f0)
    this.profiler = new RangeProfiler(band)
    this.ring = new Float32Array(band.n * 4)
    this.frame = new Float32Array(band.n)
    const offs = this.maxOff + 1
    this.accRe = new Float64Array(offs)
    this.accIm = new Float64Array(offs)
    this.hRe = new Float64Array(offs * this.w)
    this.hIm = new Float64Array(offs * this.w)
    this.motionEma = new Float64Array(offs)
    this.prevRe = new Float64Array(offs)
    this.prevIm = new Float64Array(offs)
    this.mHist = new Float64Array(Math.round(this.fs * 60))
    this.raw = new Float64Array(Math.round(this.fs * 8))
    this.mmHist = new Float64Array(this.w)
    this.mags = new Float64Array(this.k)
    this.zr = new Float64Array(offs)
    this.zi = new Float64Array(offs)
    this.mSorted = new Float64Array(this.mHist.length)
    this.rateSeries = new Float64Array(this.w)
    this.sx = new Float64Array(this.w)
    this.sy = new Float64Array(this.w)
    this.sp = new Float64Array(this.w)
  }

  /** Last `len` samples of an offset, oldest first, in scratch views valid until the next call. */
  private series(off: number, len: number) {
    const xs = this.sx.subarray(0, len), ys = this.sy.subarray(0, len)
    for (let i = 0; i < len; i++) {
      const p = (this.pos - len + i + this.w) % this.w
      xs[i] = this.hRe[off * this.w + p]
      ys[i] = this.hIm[off * this.w + p]
    }
    return { xs, ys }
  }

  /**
   * Feeds received audio (any block size, in order). Returns the newest
   * slow-time sample this block produced, or null if it produced none.
   */
  push(block: Float32Array): Sample | null {
    const size = this.ring.length
    const n = this.band.n
    for (let i = 0; i < block.length; i++) this.ring[(this.received + i) % size] = block[i]
    this.received += block.length
    // Fell too far behind (e.g. the page was paused): resume from the newest audio.
    if (this.received - this.cut > size - n) this.cut = this.received - n
    let out: Sample | null = null
    while (this.received - this.cut >= n) {
      for (let i = 0; i < n; i++) this.frame[i] = this.ring[(this.cut + i) % size]
      out = this.processFrame(this.frame) ?? out
    }
    return out
  }

  /** One frame: move the next cut to follow the direct path, then average the echoes behind it. */
  private processFrame(frame: Float32Array): Sample | null {
    this.profiler.process(frame)
    const { re, im } = this.profiler
    const k = this.k
    // The direct path is the strongest arrival within half a period of where it belongs. Searching
    // both sides finds it after audio is lost (it then arrives early), so the cut steps back
    // instead of locking onto an echo and skipping a period.
    let d = 0, c = -1
    for (let b = DIRECT_BIN - (k >> 1); b < DIRECT_BIN + (k >> 1); b++) {
      const v = this.amp(b)
      if (v > c) { c = v; d = b }
    }
    const l = this.amp(d - 1), r = this.amp(d + 1)
    const den = l - 2 * c + r
    const at = d + (den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / den)) : 0)
    // How many samples the direct path sits from where it should; under ¾ of a sample is left alone.
    const err = (at - DIRECT_BIN) * this.samplesPerBin
    const step = Math.abs(err) >= 0.75 ? Math.round(err) : 0
    this.cut += this.band.n + step
    if (Math.abs(step) > 3) {
      // The audio jumped (or this is the first lock-on). Frames since the last sample may
      // already hold the jump, so drop them, but keep counting: slow time follows the speaker.
      this.glitches++
      this.afterGlitch = true
      this.accRe.fill(0); this.accIm.fill(0); this.accValid = 0
    } else {
      // Echoes relative to the direct path's phase.
      const ur = re[d] / (c || 1), ui = im[d] / (c || 1)
      for (let off = 0; off <= this.maxOff; off++) {
        const b = DIRECT_BIN + off
        this.accRe[off] += re[b] * ur + im[b] * ui
        this.accIm[off] += im[b] * ur - re[b] * ui
      }
      this.accValid++
      this.echo += 0.01 * (c - this.echo)
      for (let b = 0; b < k; b++) this.mags[b] = Math.sqrt(re[b] * re[b] + im[b] * im[b])
      this.noise += 0.01 * (this.mags.sort()[k >> 1] - this.noise)
    }
    if (++this.accN < this.decim) return null
    this.accN = 0
    // A sample needs most of its frames. Noise alone (the chirp no longer reaching the mic) lets
    // an odd frame through by chance; it must produce nothing, which the session's watchdog notices.
    if (2 * this.accValid <= this.decim) {
      // A glitch late in this window: repeat the last sample once to keep slow time even.
      if (this.held || this.n === 0) {
        this.accRe.fill(0); this.accIm.fill(0); this.accValid = 0
        return null
      }
      this.held = true
      this.accRe.set(this.prevRe); this.accIm.set(this.prevIm); this.accValid = 1
    } else this.held = false
    return this.slowSample()
  }

  /** Magnitude at a signed bin of the latest spectrum: negative bins hold arrivals from just before the cut. */
  private amp(b: number) {
    const { re, im } = this.profiler
    const i = (b + re.length) % re.length
    // Not Math.hypot: V8 allocates on every call, and this runs ~8,000 times a second.
    return Math.sqrt(re[i] * re[i] + im[i] * im[i])
  }

  /** Turns the averaged frames into one slow-time sample. */
  private slowSample(): Sample {
    const { zr, zi } = this
    for (let off = 0; off <= this.maxOff; off++) {
      zr[off] = this.accRe[off] / this.accValid
      zi[off] = this.accIm[off] / this.accValid
    }
    this.accRe.fill(0); this.accIm.fill(0); this.accValid = 0
    const fs = this.fs
    const i = this.n++

    for (let off = 0; off <= this.maxOff; off++) {
      this.hRe[off * this.w + this.pos] = zr[off]
      this.hIm[off * this.w + this.pos] = zi[off]
    }
    this.pos = (this.pos + 1) % this.w
    this.filled = Math.min(this.w, this.filled + 1)

    // A glitch is not body movement: compare against this sample instead of the one before it.
    if (this.afterGlitch) {
      this.prevRe.set(zr); this.prevIm.set(zi)
      this.afterGlitch = false
    }
    // Movement: sudden broadband change across the candidate offsets.
    let m = 0
    for (let off = 2; off <= this.maxOff; off++) {
      const dm = (zr[off] - this.prevRe[off]) ** 2 + (zi[off] - this.prevIm[off]) ** 2
      m += dm
      this.motionEma[off] += 0.1 * (Math.sqrt(dm) - this.motionEma[off])
    }
    this.prevRe.set(zr); this.prevIm.set(zi)
    this.mHist[i % this.mHist.length] = m
    if (i % Math.round(fs) === 0) {
      const len = Math.min(i + 1, this.mHist.length)
      this.mSorted.set(this.mHist.subarray(0, len))
      this.mMedian = this.mSorted.subarray(0, len).sort()[len >> 1]
    }
    // A spike counts once the next sample also changes clearly. A lone spike is an audio glitch:
    // a block lost late in a frame can slip past detection, and the sample after it reads as still.
    const typical = i > fs * 5 && this.mMedian > 0 ? this.mMedian : Infinity
    if (this.spike && m > 10 * typical) {
      this.movingUntil = i + Math.round(fs * 3)
      this.center = null // the scene changed; refit
    }
    this.spike = m > 40 * typical
    const moving = i <= this.movingUntil

    if (this.filled >= fs * 10 && (i % Math.round(fs * 3) === 0 || this.sel < 0)) this.select()
    if (this.sel >= 0 && !moving && (i % Math.round(fs * 3) === 0 || !this.center)) this.refit()

    let mm: number | null = null
    if (this.sel >= 0 && this.center) {
      const ang = Math.atan2(zi[this.sel] - this.center.cy, zr[this.sel] - this.center.cx)
      let da = ang - this.lastAngle
      da -= 2 * Math.PI * Math.round(da / (2 * Math.PI))
      this.lastAngle = ang
      this.cum += da
      const rawMm = (this.cum * this.lambdaMm) / (4 * Math.PI)
      this.raw[i % this.raw.length] = rawMm
      // Centred on the samples since tracking (re)started, so values from before a gap don't offset it.
      const cnt = Math.min(++this.rawN, this.raw.length)
      let mean = 0
      for (let j = 0; j < cnt; j++) mean += this.raw[(i - j) % this.raw.length]
      mm = rawMm - mean / cnt
    } else this.rawN = 0
    this.mmHist[i % this.w] = mm ?? 0

    if (i % Math.round(fs) === 0) {
      for (let j = 0; j < this.w; j++) this.rateSeries[j] = this.mmHist[(i + 1 + j) % this.w]
      const pk = mm === null ? null : autocorrPeak(this.rateSeries, Math.round(fs * 1.5), Math.round(fs * 10))
      this.quality = pk ? Math.max(0, pk.r) : 0
      this.rate = pk && pk.r >= 0.5 ? (60 * fs) / pk.lag : null
    }

    const profile = new Float32Array(this.maxOff + 1)
    let peak = 0
    for (let off = 2; off <= this.maxOff; off++) peak = Math.max(peak, this.motionEma[off])
    if (peak > 0) for (let off = 2; off <= this.maxOff; off++) profile[off] = this.motionEma[off] / peak

    return {
      t: i / fs,
      mm,
      rate: this.rate,
      quality: this.quality,
      distance: this.sel >= 0 ? this.sel * metersPerBin(this.band) : null,
      moving,
      echo: this.echo,
      noise: this.noise,
      glitches: Math.max(0, this.glitches),
      profile,
      tracked: this.sel,
    }
  }

  /** Picks the offset with the strongest periodic motion in the breathing band. */
  private select() {
    const len = Math.min(this.filled, Math.round(this.fs * 20))
    let best = -1, bestScore = 0, curScore = 0
    for (let off = 2; off <= this.maxOff; off++) {
      const { xs, ys } = this.series(off, len)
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
      const p = this.sp.subarray(0, len)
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

  private refit() {
    const len = Math.min(this.filled, Math.round(this.fs * 20))
    const { xs, ys } = this.series(this.sel, len)
    const c = fitCircle(xs, ys)
    if (!c) return
    this.center = { cx: c.cx, cy: c.cy }
    // Keep the displacement continuous across a new centre.
    this.lastAngle = Math.atan2(ys[len - 1] - c.cy, xs[len - 1] - c.cx)
  }
}

// A simulated bedroom for the sonar tests: the phone's direct speaker-to-mic
// path, a wall, and a breathing chest, played through the whole pipeline.
import { chirpPhase, makeBand, SPEED_OF_SOUND, taper, Tracker, type Sample } from '../src/sonar/dsp.ts'
import { Recorder } from '../src/sonar/night.ts'

export type SimOptions = {
  /** Breaths per minute. */
  bpm?: number
  /** Chest movement amplitude in millimetres (peak-to-peak is twice this). */
  depthMm?: number
  /** Chest echo power over the microphone's noise power, per audio sample, in dB. */
  snrDb?: number
  /** Seconds [from, to) during which the chest stops moving. */
  still?: [number, number]
  /** Seconds [from, to) during which the sleeper rolls over: the body sweeps from 0.4 to 1.4 m (as strong an echo as the wall) and the chest ends 6 cm further away. */
  shift?: [number, number]
  /** Output→input delay of the audio stack, in samples. */
  latency?: number
  /** Speaker/mic clock mismatch, which makes the delay creep. */
  driftPpm?: number
  /** Every this many seconds the mic loses one 128-sample block (an Android-style glitch). */
  dropEveryS?: number
  f0?: number
  /** From this second the speaker is silent (volume down) and the microphone hears only noise. */
  quietFrom?: number
}

const SR = 48000
const CHEST_GAIN = 0.01
const ARM_GAIN = 0.05

export function simulate(seconds: number, { bpm = 15, depthMm = 4, snrDb = 16, still, shift, latency: latencySamples = 3721, driftPpm = 0, dropEveryS = 0, f0, quietFrom = Infinity }: SimOptions = {}) {
  const band = makeBand(SR, 1024, f0)
  // The transmitted chirp at any time: one period tabulated at 128× the sample
  // rate and interpolated (error under 1e-4 of full scale, far below the noise).
  const len = band.n * 128
  const table = Float64Array.from({ length: len + 1 }, (_, i) => taper(band, i / 128 / SR) * Math.cos(chirpPhase(band, i / 128 / SR)))
  const tx = (time: number) => {
    let p = (time * SR * 128) % len
    if (p < 0) p += len
    const i = Math.floor(p)
    return table[i] + (p - i) * (table[i + 1] - table[i])
  }
  // Unknown output→input delay of the audio stack; mismatched clocks make it creep.
  const latencyAt = (t: number) => latencySamples / SR + t * driftPpm * 1e-6 - (dropEveryS ? Math.floor(t / dropEveryS) * 128 : 0) / SR
  const chest = (t: number) => {
    const stopped = still && t >= still[0] && t < still[1]
    return 0.8 + 0.06 * rolled(t) + (stopped ? 0 : depthMm * 1e-3 * Math.sin((2 * Math.PI * bpm * t) / 60))
  }
  const rolled = (t: number) => (shift ? Math.min(1, Math.max(0, (t - shift[0]) / (shift[1] - shift[0]))) : 0)
  const arm = (t: number) => (shift && t >= shift[0] && t < shift[1] ? ARM_GAIN : 0)
  // Uniform noise scaled to the requested power: the echo's RMS is CHEST_GAIN/√2.
  const noiseAmp = Math.sqrt(3) * (CHEST_GAIN / Math.SQRT2) * 10 ** (-snrDb / 20)
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noiseAmp

  const tracker = new Tracker(band)
  const rec = new Recorder(0)
  const samples: Sample[] = []
  const frame = new Float32Array(band.n)
  const frames = Math.floor((seconds * SR) / band.n)
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < band.n; i++) {
      const t = (f * band.n + i) / SR
      const latency = latencyAt(t)
      frame[i] = t >= quietFrom ? noise() :
        0.5 * tx(t - latency - 0.05 / SPEED_OF_SOUND) +
        0.05 * tx(t - latency - (2 * 2.1) / SPEED_OF_SOUND) +
        CHEST_GAIN * tx(t - latency - (2 * chest(t)) / SPEED_OF_SOUND) +
        arm(t) * tx(t - latency - (2 * (0.4 + rolled(t))) / SPEED_OF_SOUND) +
        noise()
    }
    const s = tracker.push(frame)
    if (s) {
      samples.push(s)
      rec.add(s.t * 1000, s)
    }
  }
  return { samples, rec }
}

/** Share of samples after `after` seconds with a breathing trace and a rate within 1 breath/min of `bpm`. */
export function trackedShare(samples: Sample[], after: number, bpm = 15) {
  const late = samples.filter((s) => s.t > after)
  return late.filter((s) => s.mm !== null && s.rate !== null && Math.abs(s.rate - bpm) < 1).length / late.length
}

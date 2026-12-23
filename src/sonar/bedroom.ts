// A simulated bedroom: what the phone's microphone would hear from its own
// chirp, the direct speaker-to-mic path, a wall and a breathing chest. The
// tests run the tracker on it, and the first screen shows it following one.
import { chirpPhase, makeBand, SPEED_OF_SOUND, taper, type Band } from './dsp.ts'

export type BedroomOptions = {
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
const OVERSAMPLE = 128

/** The simulated phone's sonar band. */
export const bedroomBand = (f0?: number) => makeBand(SR, 1024, f0)

/** A microphone in a simulated bedroom, with the chest 0.8 m away; `next` fills the next frame. */
export function bedroom({ bpm = 15, depthMm = 4, snrDb = 16, still, shift, latency: latencySamples = 3721, driftPpm = 0, dropEveryS = 0, f0, quietFrom = Infinity }: BedroomOptions = {}): {
  band: Band
  next(frame: Float32Array): void
} {
  const band = bedroomBand(f0)
  // The transmitted chirp at any time: one period tabulated at 128× the sample
  // rate and interpolated (error under 1e-4 of full scale, far below the noise).
  const len = band.n * OVERSAMPLE
  const table = Float32Array.from({ length: len + 1 }, (_, i) => taper(band, i / OVERSAMPLE / SR) * Math.cos(chirpPhase(band, i / OVERSAMPLE / SR)))
  const tx = (time: number) => {
    let p = (time * SR * OVERSAMPLE) % len
    if (p < 0) p += len
    const i = Math.floor(p)
    return table[i] + (p - i) * (table[i + 1] - table[i])
  }
  // Unknown output→input delay of the audio stack; mismatched clocks make it creep.
  const latencyAt = (t: number) => latencySamples / SR + t * driftPpm * 1e-6 - (dropEveryS ? Math.floor(t / dropEveryS) * 128 : 0) / SR
  const rolled = (t: number) => (shift ? Math.min(1, Math.max(0, (t - shift[0]) / (shift[1] - shift[0]))) : 0)
  const chest = (t: number) => {
    const stopped = still && t >= still[0] && t < still[1]
    return 0.8 + 0.06 * rolled(t) + (stopped ? 0 : depthMm * 1e-3 * Math.sin((2 * Math.PI * bpm * t) / 60))
  }
  const arm = (t: number) => (shift && t >= shift[0] && t < shift[1] ? ARM_GAIN : 0)
  // Uniform noise scaled to the requested power: the echo's RMS is CHEST_GAIN/√2.
  const noiseAmp = Math.sqrt(3) * (CHEST_GAIN / Math.SQRT2) * 10 ** (-snrDb / 20)
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noiseAmp

  let f = 0
  return {
    band,
    next(frame) {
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
      f++
    },
  }
}

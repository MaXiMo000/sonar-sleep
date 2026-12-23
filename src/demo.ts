// The first screen's demonstration: the app's own tracker following a
// simulated sleeper in real time, before anyone grants the microphone.
import { createStore } from './lib/store.ts'
import { bedroom, bedroomBand } from './sonar/bedroom.ts'
import { metersPerBin, Tracker, type Sample } from './sonar/dsp.ts'

/** Latest sample from the simulated sonar while the demonstration runs. */
export const demo = createStore<Sample | null>(null)

/** Metres per range bin of the simulated sonar. */
export const DEMO_MPB = metersPerBin(bedroomBand())

/** Seconds of audio run ahead at the start: the chest is found after ~10 s, the rate after ~15 s, and 40 s fills the 30 s trace. */
export const HEAD_START_S = 40

/** Starts the demonstration and returns a stop function. */
export function startDemo(): () => void {
  const { band, next } = bedroom()
  const tracker = new Tracker(band)
  const frame = new Float32Array(band.n)
  const frameS = band.n / band.sampleRate
  const t0 = performance.now()
  let simS = 0
  let raf = 0
  const step = () => {
    // Up to 4 s of audio per animation frame, so the head start never blocks the page.
    const until = Math.min(simS + 4, HEAD_START_S + (performance.now() - t0) / 1000)
    for (; simS < until; simS += frameS) {
      next(frame)
      const s = tracker.push(frame)
      if (s) demo.set(s)
    }
    raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return () => {
    cancelAnimationFrame(raf)
    demo.set(null)
  }
}

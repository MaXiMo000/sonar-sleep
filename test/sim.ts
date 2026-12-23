// Runs the whole pipeline on the simulated bedroom (src/sonar/bedroom.ts).
import { bedroom, type BedroomOptions } from '../src/sonar/bedroom.ts'
import { Tracker, type Sample } from '../src/sonar/dsp.ts'
import { Recorder } from '../src/sonar/night.ts'

export type SimOptions = BedroomOptions

export function simulate(seconds: number, opts: SimOptions = {}) {
  const room = bedroom(opts)
  const tracker = new Tracker(room.band)
  const rec = new Recorder(0)
  const samples: Sample[] = []
  const frame = new Float32Array(room.band.n)
  for (let f = Math.floor((seconds * room.band.sampleRate) / room.band.n); f > 0; f--) {
    room.next(frame)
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

// End-to-end check of the sonar pipeline on a simulated bedroom: a direct
// speaker-to-mic path, a wall, and a breathing chest that stops for 25 s.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandLevels, chirpPhase, fft, makeBand, SPEED_OF_SOUND, taper, Tracker, type Sample } from '../src/sonar/dsp.ts'
import { analyze, decodeWave, encodeWave, Recorder, WAVE_FS, withSummary } from '../src/sonar/night.ts'

test('fft matches a direct DFT', () => {
  const n = 16
  const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + (i % 3))
  const im = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 0.3))
  const [r0, i0] = [re.slice(), im.slice()]
  fft(re, im)
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0
    for (let t = 0; t < n; t++) {
      const a = (-2 * Math.PI * k * t) / n
      sr += r0[t] * Math.cos(a) - i0[t] * Math.sin(a)
      si += r0[t] * Math.sin(a) + i0[t] * Math.cos(a)
    }
    assert.ok(Math.abs(sr - re[k]) < 1e-9 && Math.abs(si - im[k]) < 1e-9)
  }
})

test('band levels show where a tone sits', () => {
  const tone = Float32Array.from({ length: 1024 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 20500 * i) / 48000))
  const levels = bandLevels(tone, 48000)
  const loudest = levels.reduce((a, b) => (b.db > a.db ? b : a))
  assert.equal(loudest.hz, 20000)
  assert.ok(loudest.db > -10 && levels.find((l) => l.hz === 16000)!.db < loudest.db - 40)
})

test('wave encoding round-trips with gaps', () => {
  const w = Float32Array.from([0, 1.23, -4.56, NaN, 7.89])
  const back = decodeWave(encodeWave(w))
  assert.equal(back.length, 5)
  assert.ok(Number.isNaN(back[3]))
  assert.ok(Math.abs(back[2] + 4.56) < 0.006)
})

type SimOptions = {
  /** Output→input delay of the audio stack, in samples. */
  latency?: number
  /** Speaker/mic clock mismatch, which makes the delay creep. */
  driftPpm?: number
  /** Every this many seconds the mic loses one 128-sample block (an Android-style glitch). */
  dropEveryS?: number
  f0?: number
}

function simulate(seconds: number, apnea: [number, number] | null, { latency: latencySamples = 3721, driftPpm = 0, dropEveryS = 0, f0 }: SimOptions = {}) {
  const sr = 48000
  const band = makeBand(sr, 1024, f0)
  const T = band.n / sr
  const tx = (time: number) => {
    const tm = ((time % T) + T) % T
    return taper(band, tm) * Math.cos(chirpPhase(band, tm))
  }
  // unknown output→input delay of the audio stack; mismatched clocks make it creep
  const latencyAt = (t: number) =>
    latencySamples / sr + t * driftPpm * 1e-6 - (dropEveryS ? Math.floor(t / dropEveryS) * 128 : 0) / sr
  const chest = (t: number) => {
    const still = apnea && t >= apnea[0] && t < apnea[1]
    return 0.8 + (still ? 0 : 0.004 * Math.sin(2 * Math.PI * 0.25 * t))
  }
  const tracker = new Tracker(band)
  const rec = new Recorder(0)
  const samples: Sample[] = []
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004
  const frame = new Float32Array(band.n)
  const frames = Math.floor(seconds / T)
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < band.n; i++) {
      const t = (f * band.n + i) / sr
      const latency = latencyAt(t)
      frame[i] =
        0.5 * tx(t - latency - 0.05 / SPEED_OF_SOUND) +
        0.05 * tx(t - latency - (2 * 2.1) / SPEED_OF_SOUND) +
        0.01 * tx(t - latency - (2 * chest(t)) / SPEED_OF_SOUND) +
        noise()
    }
    const s = tracker.push(frame)
    if (s) { samples.push(s); rec.add(s.t * 1000, s) }
  }
  return { samples, rec }
}

test('tracks breathing rate, distance and a 25 s pause', () => {
  const { samples, rec } = simulate(240, [150, 175])
  const at = (t: number) => samples.find((s) => s.t >= t)!

  const live = at(120)
  assert.ok(live.rate !== null && Math.abs(live.rate - 15) < 1, `live rate ${live.rate}`)
  assert.ok(live.distance !== null && Math.abs(live.distance - 0.775) < 0.1, `distance ${live.distance}`)

  const wave = rec.wave()
  const s = analyze(wave, rec.moving())
  // Chest moves ±4 mm: peak-to-peak should read close to 8 mm.
  const win = Array.from(wave.subarray(100 * WAVE_FS, 120 * WAVE_FS))
  const p2p = Math.max(...win) - Math.min(...win)
  assert.ok(p2p > 6 && p2p < 10, `peak-to-peak ${p2p}`)

  assert.equal(s.events.length, 1, JSON.stringify(s.events))
  const e = s.events[0]
  assert.equal(e.kind, 'pause')
  assert.ok(e.t > 145 && e.t < 160 && e.dur >= 15 && e.dur <= 30, JSON.stringify(e))
  const m = s.perMinute[1]
  assert.ok(m !== null && Math.abs(m - 15) < 1, `minute rate ${m}`)

  // A crash checkpoint (saved without analysis) recovers to the same findings.
  const recovered = withSummary(rec.toNight('x', 0, false)).summary
  assert.deepEqual(recovered.events, s.events)
  assert.equal(recovered.rate?.avg, s.rate?.avg)
})

const trackedShare = (samples: Sample[], after: number) => {
  const late = samples.filter((s) => s.t > after)
  return late.filter((s) => s.mm !== null && s.rate !== null && Math.abs(s.rate - 15) < 1).length / late.length
}

// Phones drop audio blocks and run speaker and mic on slightly different clocks.
// Before frames were cut at the direct path, both of these scored 0%.
test('keeps tracking through dropped audio blocks', () => {
  const share = trackedShare(simulate(120, null, { dropEveryS: 3 }).samples, 40)
  assert.ok(share > 0.9, `tracked ${share.toFixed(2)}`)
})

test('keeps tracking under speaker/mic clock drift', () => {
  const share = trackedShare(simulate(120, null, { driftPpm: 10 }).samples, 40)
  assert.ok(share > 0.9, `tracked ${share.toFixed(2)}`)
})

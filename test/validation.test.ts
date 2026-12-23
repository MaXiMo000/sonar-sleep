// Validation on simulated data. The tracker runs through a simulated bedroom
// across breathing rates, chest movement, noise, clock drift, dropped audio,
// both bands and a roll-over. The night analysis runs on synthetic 8-hour nights: calm ones,
// and ones with dips of known depth and length planted in them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/sonar/night.ts'
import { plantDips, syntheticNight } from '../src/sonar/sampleNight.ts'
import { simulate, trackedShare, type SimOptions } from './sim.ts'

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]

const SWEEP: [string, SimOptions][] = [
  ['7 breaths/min', { bpm: 7 }],
  ['10 breaths/min', { bpm: 10 }],
  ['20 breaths/min', { bpm: 20 }],
  ['30 breaths/min', { bpm: 30 }],
  ['40 breaths/min', { bpm: 40 }],
  ['±0.5 mm of chest movement', { depthMm: 0.5 }],
  ['±1 mm of chest movement', { depthMm: 1 }],
  ['±8 mm of chest movement', { depthMm: 8 }],
  ['an echo as loud as the noise', { snrDb: 0 }],
  ['an echo 20 dB under the noise', { snrDb: -20 }],
  ['±0.5 mm in noise 10 dB over the echo', { depthMm: 0.5, snrDb: -10 }],
  ['-100 ppm clock drift', { driftPpm: -100 }],
  ['+100 ppm clock drift', { driftPpm: 100 }],
  ['+500 ppm clock drift', { driftPpm: 500 }],
  ['a dropped audio block every 0.5 s', { dropEveryS: 0.5 }],
  ['a dropped audio block every 2 s', { dropEveryS: 2 }],
  ['the Strong band (16–20 kHz)', { f0: 16000 }],
]

for (const [name, opts] of SWEEP) {
  test(`tracks ${name}`, () => {
    const bpm = opts.bpm ?? 15
    const { samples } = simulate(75, opts)
    // The rate needs about 30 s of locked breathing, so each run is judged from 40 s on.
    const share = trackedShare(samples, 40, bpm)
    const rate = median(samples.filter((s) => s.t > 40 && s.rate !== null).map((s) => s.rate!))
    assert.ok(share > 0.9, `tracked ${share.toFixed(2)}`)
    assert.ok(Math.abs(rate - bpm) < 0.25, `median rate ${rate}`)
  })
}

test('flags a roll-over as movement and finds the breathing again, also through audio glitches', () => {
  for (const dropEveryS of [0, 1]) {
    const { samples } = simulate(120, { shift: [60, 62], dropEveryS })
    const moving = samples.filter((s) => s.moving)
    // Only the roll-over: a glitch is not a movement.
    assert.ok(moving.length && moving[0].t >= 60 && moving[0].t < 61 && moving.at(-1)!.t < 66, `moving ${moving[0]?.t}–${moving.at(-1)?.t}`)
    // The chest ended 6 cm further away.
    assert.ok(trackedShare(samples, 95) > 0.9)
    assert.ok(Math.abs(samples.at(-1)!.distance! - 0.86) < 0.05, `distance ${samples.at(-1)!.distance}`)
  }
})

test('a calm night has no dips', () => {
  for (const seed of [1, 2, 3]) {
    const { wave, moving } = syntheticNight(seed, 8)
    const s = analyze(wave, moving)
    assert.deepEqual(s.events, [], `night ${seed}`)
    assert.ok(s.rate && Math.abs(s.rate.avg - 14) < 1, `night ${seed} rate ${s.rate?.avg}`)
  }
})

test('finds planted dips with their depth class, start and length', () => {
  // Depth is the share of breathing removed; 70% or more is a deep dip.
  const planted = [
    { dur: 20, depth: 0.85 },
    { dur: 45, depth: 0.55 },
    { dur: 30, depth: 1 },
    { dur: 15, depth: 0.9 },
    { dur: 25, depth: 0.6 },
    { dur: 60, depth: 0.8 },
  ]
  for (const seed of [1, 2, 3]) {
    const { wave, moving } = syntheticNight(seed, 8)
    const dips = plantDips(wave, moving, planted)
    const found = analyze(wave, moving).events
    assert.equal(found.length, dips.length, `night ${seed}: ${JSON.stringify(found)}`)
    dips.forEach((d, k) => {
      const e = found[k]
      assert.equal(e.kind, d.depth >= 0.7 ? 'pause' : 'shallow', `night ${seed} dip ${k}`)
      assert.ok(Math.abs(e.t - d.t) <= 3 && Math.abs(e.dur - d.dur) <= 6, `night ${seed} dip ${k}: planted ${d.t}+${d.dur}, found ${e.t}+${e.dur}`)
    })
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isSample } from '../src/lib/samples.ts'
import { sampleNight } from '../src/sonar/sampleNight.ts'

const now = new Date(2026, 11, 22, 9).getTime()

test('sample nights are repeatable, dated back from today and marked as samples', () => {
  const a = sampleNight(1, now)
  assert.deepEqual(sampleNight(1, now), a)
  assert.equal(a.id, 'sample-1')
  assert.ok(isSample(a.id) && !isSample('3f2b1c9e-0000-4000-8000-000000000000'))
  const start = new Date(a.startedAt)
  assert.deepEqual([start.getDate(), start.getHours() >= 22], [21, true]) // the evening before
})

test('sample nights look like real ones: hours of breathing near 14/min and the planted dips', () => {
  for (const d of [1, 2, 3]) {
    const { summary } = sampleNight(d, now)
    assert.ok(summary.tracked > 6 * 3600 && summary.rate && Math.abs(summary.rate.avg - 14) < 1.5, JSON.stringify(summary.rate))
    assert.equal(summary.events.length, (d * 5) % 7, `night ${d}`)
  }
})

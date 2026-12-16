import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agreement, pairs, parseReference, plot, referenceRate } from '../scripts/bland-altman.ts'

const t0 = Date.parse('2026-12-01T23:00:00Z') / 1000
const iso = (s: number) => new Date(s * 1000).toISOString()

test('reference breaths and belt rates become per-minute rates', () => {
  // A breath every 4 s for two minutes: 15 a minute.
  const breaths = parseReference(['time', ...Array.from({ length: 31 }, (_, i) => iso(t0 + 4 * i))].join('\n'))
  assert.deepEqual([referenceRate(breaths, t0), referenceRate(breaths, t0 + 60), referenceRate(breaths, t0 + 3600)], [15, 15, null])
  // Unix seconds from a clock 30 s behind the phone's.
  const late = parseReference(Array.from({ length: 16 }, (_, i) => String(t0 - 30 + 4 * i)).join('\n'), 30)
  assert.equal(referenceRate(late, t0), 15)
  const belt = parseReference(`time,rate\n${iso(t0 + 10)},14\n${iso(t0 + 40)},16`)
  assert.equal(referenceRate(belt, t0), 15)
})

test('pairs only the minutes both measured', () => {
  const ref = parseReference(`time,rate\n${iso(t0 + 5)},15\n${iso(t0 + 65)},13\n${iso(t0 + 125)},14`)
  const night = { startedAt: iso(t0), summary: { perMinute: [15.2, null, 14.5, 12] } }
  assert.deepEqual(pairs(night, ref), [[15.2, 15], [14.5, 14]])
})

test('limits of agreement allow for several minutes per night', () => {
  const night = (diffs: number[]) => diffs.map((d): [number, number] => [14 + d, 14])
  const one = agreement([night([1, 2, 3])])
  assert.deepEqual([one.bias, one.sd], [2, 1])
  // Treating all six minutes as independent would give an SD of √2; the nights differ, so it is √(8/3).
  const two = agreement([night([1, 2, 3]), night([-1, 0, 1])])
  assert.equal(two.bias, 1)
  assert.ok(Math.abs(two.sd - Math.sqrt(8 / 3)) < 1e-12 && Math.abs(two.upper - (1 + 1.96 * Math.sqrt(8 / 3))) < 1e-12)
  assert.deepEqual([two.within1, two.within2], [4 / 6, 5 / 6])
  assert.match(plot(night([1, 2, 3]), one), /^<svg[\s\S]*bias 2\.00[\s\S]*<\/svg>$/)
})

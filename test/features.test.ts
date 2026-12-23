import { test } from 'node:test'
import assert from 'node:assert/strict'
import { insights, nightKey } from '../src/lib/insights.ts'
import { followScore, guide, PATTERNS } from '../src/sonar/breath.ts'
import type { Night } from '../src/sonar/night.ts'

test('guide moves through each phase of a pattern', () => {
  const box = PATTERNS.find((p) => p.id === 'box')!
  assert.deepEqual([1, 5, 9, 13].map((t) => guide(box, t).phase), ['in', 'hold', 'out', 'rest'])
  assert.equal(guide(box, 4.5).level, 1)
  assert.equal(guide(box, 16).phase, 'in') // next cycle
})

test('follow score rewards breathing in time, even inverted and late', () => {
  const fs = 4
  const calm = PATTERNS[0]
  const target = Array.from({ length: 240 }, (_, i) => guide(calm, i / fs).level)
  const late = target.map((_, i) => -3 * (target[i - 4] ?? 0)) // 1 s behind, opposite sign
  const random = target.map((_, i) => Math.sin(i * 1.7) * Math.cos(i * 0.31))
  assert.ok(followScore(late, target, 2 * fs)! > 95)
  assert.ok(followScore(random, target, 2 * fs)! < 40)
  assert.equal(followScore([1, 2], [1, 2], 8), null)
})

const night = (start: string, eph: number | null, rate = 14): Night => ({
  version: 1, id: start, startedAt: start, endedAt: start, wave: '', moves: [],
  summary: { tracked: 3600, rate: { avg: rate, min: rate, max: rate }, perMinute: [], events: [], eventsPerHour: eph, longest: 0, restless: 0 },
})

test('nights after midnight belong to the evening before', () => {
  assert.equal(nightKey(new Date(2026, 10, 27, 1, 30).toISOString()), '2026-11-26')
  assert.equal(nightKey(new Date(2026, 10, 26, 23, 0).toISOString()), '2026-11-26')
})

test('streak counts consecutive nights and survives the daytime', () => {
  const at = (d: number, h: number) => new Date(2026, 10, d, h).toISOString()
  const nights = [night(at(24, 23), 3), night(at(26, 1), 1.2), night(at(26, 23), 5), night(at(22, 23), 0.4)]
  const noon = new Date(2026, 10, 27, 12).getTime()
  const r = insights(nights, noon)
  assert.equal(r.streak, 3) // 24th, 25th (01:00 on 26th), 26th; the 23rd is missing
  assert.equal(r.best?.summary.eventsPerHour, 0.4)
  assert.equal(r.thisWeek.nights, 4)
  assert.equal(insights(nights, new Date(2026, 10, 29, 12).getTime()).streak, 0) // a missed night breaks it
})

test('the first paint in index.html says the same as the first screen it stands in for', async () => {
  const { readFileSync } = await import('node:fs')
  const words = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const html = words(readFileSync('index.html', 'utf8'))
  const intro = words(readFileSync('src/components/Intro.tsx', 'utf8'))
  for (const line of ['Your phone can follow your breathing from a metre away.', 'Its speaker plays chirps above human hearing and its microphone listens to the echoes. As your chest rises and falls by a few millimetres, the echoes shift. No wearable, no camera, and the audio never leaves the phone.'])
    assert.ok(html.includes(line) && intro.includes(line), line)
})

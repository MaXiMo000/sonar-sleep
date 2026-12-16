import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Watchdog } from '../src/lib/watchdog.ts'

test('restarts a silent sonar, reports it stopped after two failed restarts, and recovers', () => {
  const w = new Watchdog(0)
  const at = (s: number) => w.check(s * 1000)
  assert.deepEqual(at(9), { health: 'ok', restart: false })
  assert.deepEqual(at(10), { health: 'recovering', restart: true })
  assert.deepEqual(at(15), { health: 'recovering', restart: false })
  assert.deepEqual(at(25), { health: 'recovering', restart: true })
  assert.deepEqual(at(40), { health: 'stopped', restart: true })
  assert.deepEqual(at(100), { health: 'stopped', restart: false })
  assert.deepEqual(at(160), { health: 'stopped', restart: true })
  w.sample(161_000)
  assert.deepEqual(at(165), { health: 'ok', restart: false })
  // A later stall starts over with a quick restart.
  assert.deepEqual(at(171), { health: 'recovering', restart: true })
})

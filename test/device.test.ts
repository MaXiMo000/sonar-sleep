import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessDevice, type DeviceFacts } from '../src/lib/deviceCheck.ts'

const phone: DeviceFacts = { secure: true, microphone: true, worklet: true, sampleRate: 48000, permission: 'prompt', wakeLock: true, touch: true }
const levels = (f: Partial<DeviceFacts>) => assessDevice({ ...phone, ...f }).map((c) => c.level)

test('a capable phone passes, and says the microphone question is coming', () => {
  assert.deepEqual(levels({}), ['ok', 'ok', 'ok'])
  assert.equal(assessDevice(phone)[0].text, 'You’ll be asked for the microphone')
})

test('anything that stops the sonar is a blocker, with a fix', () => {
  for (const f of [{ secure: false }, { worklet: false }, { permission: 'denied' as const }, { sampleRate: 22050 }]) {
    const bad = assessDevice({ ...phone, ...f }).filter((c) => c.level === 'bad')
    assert.equal(bad.length, 1, JSON.stringify(f))
    assert.ok(bad[0].fix, JSON.stringify(f))
  }
})

test('a missing wake lock or a computer is a warning, not a blocker; 44.1 kHz narrows the band', () => {
  assert.deepEqual(levels({ wakeLock: false, touch: false }), ['ok', 'ok', 'warn', 'warn'])
  assert.match(assessDevice({ ...phone, sampleRate: 44100 })[1].fix!, /18 to 21 kHz/)
})

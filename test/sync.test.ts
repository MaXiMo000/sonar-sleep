import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planSync } from '../src/lib/syncPlan.ts'

const server = (ids: string[] = [], deleted: string[] = []) => ({ ids: new Set(ids), deleted: new Set(deleted) })
const none = { upload: [], tag: [], drop: [], download: [] }

test('a server that lost its data gets the nights back instead of emptying the device', () => {
  // The free plan's database starts empty after a restart: an empty list is not a deletion.
  const local = [{ id: 'a', owner: 'u1' }, { id: 'b', owner: 'u1' }]
  assert.deepEqual(planSync(local, server(), 'u1'), { ...none, upload: ['a', 'b'] })
})

test('a night deleted on another device is dropped here, not uploaded again', () => {
  const local = [{ id: 'gone', owner: 'u1', synced: true }, { id: 'kept', owner: 'u1', synced: true }]
  assert.deepEqual(planSync(local, server(['kept', 'from-phone-2'], ['gone']), 'u1'), { ...none, drop: ['gone'], download: ['from-phone-2'] })
})

test('a newer copy of a night the server already has is uploaded again', () => {
  // Another tab synced tonight's checkpoint; the full night saved in the morning replaces it.
  const local = [{ id: 'tonight', owner: 'u1' }, { id: 'last-night', owner: 'u1', synced: true }]
  assert.deepEqual(planSync(local, server(['tonight', 'last-night']), 'u1'), { ...none, upload: ['tonight'] })
})

test("another account's nights are never uploaded, deleted or taken over", () => {
  const local = [{ id: 'a', owner: 'u1' }, { id: 'b', owner: 'u1' }]
  assert.deepEqual(planSync(local, server(), 'u2'), none)
  // Even where an older version leaked them into u2's account, they stay u1's here.
  assert.deepEqual(planSync(local, server(['a'], ['b']), 'u2'), none)
})

test('nights recorded while signed out join the account that signs in; checkpoints wait', () => {
  const local = [{ id: 'before-sign-up' }, { id: 'tonight', partial: true }]
  assert.deepEqual(planSync(local, server(), 'u1'), { ...none, upload: ['before-sign-up'] })
})

test('nights synced by an older version stay local unless this account has them', () => {
  // Older versions marked nights `synced` without saying for which account.
  const local = [{ id: 'listed', synced: true }, { id: 'deleted', synced: true }, { id: 'unknown', synced: true }]
  assert.deepEqual(planSync(local, server(['listed'], ['deleted']), 'u1'), { ...none, tag: ['listed'], drop: ['deleted'] })
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planSync } from '../src/lib/syncPlan.ts'

test('sync uploads new nights, downloads missing ones, and honours remote deletes', () => {
  const local = [
    { id: 'new', synced: false },
    { id: 'kept', synced: true },
    { id: 'deleted-elsewhere', synced: true },
    { id: 'in-progress', partial: true },
  ]
  const plan = planSync(local, new Set(['kept', 'from-other-device']))
  assert.deepEqual(plan, { upload: ['new'], drop: ['deleted-elsewhere'], download: ['from-other-device'] })
})

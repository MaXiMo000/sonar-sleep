// Sample nights: made-up data that shows what reports and history look like.
// They live in memory only, never in the night store, so they can't mix with
// real nights or sync; a flag brings them back after a reload until removed.
import type { Night } from '../sonar/night.ts'
import { SAMPLE_NIGHTS } from '../sonar/sampleNight.ts'
import { createStore } from './store.ts'

const KEY = 'sample-nights'

/** The sample nights built so far, newest first; null while they are off. */
export const samples = createStore<Night[] | null>(null)

export const isSample = (id: string) => id.startsWith('sample-')

let worker: Worker | null = null

export function showSamples() {
  if (samples.get()) return
  samples.set([])
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    // storage blocked: they last until the page closes
  }
  worker = new Worker(new URL('./samples.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<Night>) => {
    const list = [...(samples.get() ?? []), e.data]
    samples.set(list)
    if (list.length === SAMPLE_NIGHTS) stop()
  }
  worker.postMessage(Date.now())
}

export function removeSamples() {
  stop()
  samples.set(null)
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing stored
  }
}

function stop() {
  worker?.terminate()
  worker = null
}

/** Brings the sample nights back after a reload if they were on. */
export function restoreSamples() {
  try {
    if (localStorage.getItem(KEY)) showSamples()
  } catch {
    // storage blocked
  }
}

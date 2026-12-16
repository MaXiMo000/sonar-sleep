// Nights live on the device first (IndexedDB); the server only mirrors them.
import type { Night } from '../sonar/night.ts'

export type LocalNight = Night & {
  /** Account the night belongs to; unset for nights recorded while signed out. */
  owner?: string
  /** This version of the night is on the server. Older versions set it without recording the account. */
  synced?: boolean
  /** A checkpoint of the night in progress. */
  partial?: boolean
}

let dbp: Promise<IDBDatabase> | null = null
function open() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('sonar-sleep', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('nights', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction('nights', mode).objectStore('nights'))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error)
  })
}

export const allNights = async () =>
  (await run<LocalNight[]>('readonly', (s) => s.getAll())).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
export const getNight = (id: string) => run<LocalNight | undefined>('readonly', (s) => s.get(id))
export const putNight = (n: LocalNight) => run<void>('readwrite', (s) => s.put(n))
export const deleteLocalNight = (id: string) => run<void>('readwrite', (s) => s.delete(id))
export const clearNights = () => run<void>('readwrite', (s) => s.clear())

import { useSyncExternalStore } from 'react'

/** Minimal observable value with a React hook. */
export function createStore<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  const subscribe = (fn: () => void) => {
    subs.add(fn)
    return () => {
      subs.delete(fn)
    }
  }
  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (p: T) => T)(value) : next
      for (const fn of subs) fn()
    },
    subscribe,
    use: () => useSyncExternalStore(subscribe, () => value),
  }
}

export type Store<T> = ReturnType<typeof createStore<T>>

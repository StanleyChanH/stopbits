import { useSyncExternalStore } from 'react'

/**
 * A 30-line external store. High-frequency data deliberately bypasses this (see Session.live);
 * only the handful of values React actually renders go through here.
 */
export function createStore<T extends object>(initial: T) {
  let state = initial
  const subs = new Set<() => void>()

  const set = (patch: Partial<T> | ((s: T) => Partial<T>)) => {
    const p = typeof patch === 'function' ? patch(state) : patch
    let changed = false
    for (const k in p) {
      if (!Object.is(p[k], state[k])) {
        changed = true
        break
      }
    }
    if (!changed) return
    state = { ...state, ...p }
    for (const f of subs) f()
  }

  const subscribe = (f: () => void) => {
    subs.add(f)
    return () => {
      subs.delete(f)
    }
  }

  function use<K extends keyof T>(key: K): T[K] {
    return useSyncExternalStore(subscribe, () => state[key])
  }

  return { get: () => state, set, subscribe, use }
}

// Timers on the browser's own clock. SDK 0.0.16 replaces setTimeout and setInterval with
// host-driven shadow timers that stall without bridge traffic, so every app's index.html saves
// the real ones first (NATIVE_TIMERS_SNIPPET). Use these for polls, frame animations and
// request timeouts. Outside a browser (tests, Node) they fall back to the global timers.

/** Starts a one-shot timer and returns its cancel function. */
export type StartTimer = (fn: () => void, ms: number) => () => void

type NativeWindow = {
  __nativeSetTimeout?: (fn: () => void, ms: number) => number
  __nativeClearTimeout?: (id: number) => void
  __nativeSetInterval?: (fn: () => void, ms: number) => number
  __nativeClearInterval?: (id: number) => void
}

/** The snippet every app's index.html runs before its module, so the shell keeps real timers. */
export const NATIVE_TIMERS_SNIPPET =
  'window.__nativeSetInterval = window.setInterval.bind(window); window.__nativeClearInterval = window.clearInterval.bind(window); window.__nativeSetTimeout = window.setTimeout.bind(window); window.__nativeClearTimeout = window.clearTimeout.bind(window)'

const native = (): NativeWindow => (typeof window === 'undefined' ? {} : (window as unknown as NativeWindow))

/** One-shot timer on the saved native setTimeout; the global one when none was saved. */
export const startNativeTimer: StartTimer = (fn, ms) => {
  const w = native()
  if (w.__nativeSetTimeout && w.__nativeClearTimeout) {
    const id = w.__nativeSetTimeout(fn, ms)
    const clear = w.__nativeClearTimeout
    return () => clear(id)
  }
  const id = setTimeout(fn, ms)
  return () => clearTimeout(id)
}

/** Repeating timer on the saved native setInterval; returns its stop function. */
export function startNativeInterval(fn: () => void, ms: number): () => void {
  const w = native()
  if (w.__nativeSetInterval) {
    const id = w.__nativeSetInterval(fn, ms)
    const clear = w.__nativeClearInterval
    // Older pages saved no clearInterval: the interval then runs for the life of the page.
    return () => clear?.(id)
  }
  const id = setInterval(fn, ms)
  return () => clearInterval(id)
}

/** A promise that settles after `ms` on the native clock. */
export const sleepNative = (ms: number): Promise<void> => new Promise((done) => void startNativeTimer(done, ms))

// Steady beat for the app. Three sources, because each one fails somewhere:
//   - a Web Worker interval: not patched by the SDK and throttled least by browsers
//     when the page is hidden (the simulator WebView, a locked phone);
//   - the browser's own setInterval, saved in index.html before the SDK loads;
//   - the SDK's shadow setInterval, which the Even host drives when iOS backgrounds the WebView.
// Extra beats are harmless: the session machine works from timestamps and the
// renderer skips pages that did not change. A minimum gap keeps CPU use flat.

export interface BeatWorker {
  onmessage: ((event: MessageEvent) => void) | null
  terminate(): void
}

export interface HeartbeatEnv {
  readonly createWorker?: (source: string) => BeatWorker | null
  readonly nativeSetInterval?: (fn: () => void, ms: number) => unknown
  readonly shadowSetInterval: (fn: () => void, ms: number) => unknown
  readonly now: () => number
}

export function startHeartbeat(onBeat: () => void, intervalMs: number, env: HeartbeatEnv): () => void {
  let last = -Infinity
  let stopped = false
  const minGap = intervalMs * 0.6
  const beat = () => {
    const t = env.now()
    if (stopped || t - last < minGap) return
    last = t
    onBeat()
  }
  const worker = env.createWorker?.(`setInterval(function () { postMessage(0) }, ${intervalMs})`) ?? null
  if (worker) worker.onmessage = beat
  env.nativeSetInterval?.(beat, intervalMs)
  env.shadowSetInterval(beat, intervalMs)
  return () => {
    stopped = true
    worker?.terminate()
  }
}

export function browserWorker(source: string): BeatWorker | null {
  try {
    return new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
  } catch {
    return null
  }
}

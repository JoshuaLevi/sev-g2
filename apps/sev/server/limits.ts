// Copied from apps/work/server/limits.ts (Cue), unchanged: a small in-memory rate limit for
// guessable inputs (pairing codes). Per process: on Vercel each warm instance counts on its
// own, which is enough to stop casual guessing.
export function createLimiter(max: number, windowMs: number, now: () => number) {
  const hits = new Map<string, number[]>()
  return {
    /** True when this key may try again. */
    allow(key: string): boolean {
      const t = now()
      const recent = (hits.get(key) ?? []).filter((at) => t - at < windowMs)
      if (recent.length >= max) {
        hits.set(key, recent)
        return false
      }
      hits.set(key, [...recent, t])
      if (hits.size > 5000) hits.delete(hits.keys().next().value as string)
      return true
    },
  }
}

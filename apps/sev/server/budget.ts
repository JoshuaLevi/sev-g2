// Whether the AI budget lasts, for /api/health: OpenRouter's key endpoint gives the key's limit
// and usage (https://openrouter.ai/docs/api-reference/limits). Asked at most once per 5 minutes
// per instance, with a short timeout; health shows only a word, never an amount or the label.
import { withTimeout, type Fetch } from './fetch'

export type Budget = 'ok' | 'low' | 'used up' | 'unknown' | 'off'

export const KEY_URL = 'https://openrouter.ai/api/v1/key'
export const BUDGET_CACHE_MS = 5 * 60_000
/** Low under one dollar or a tenth of the limit. */
export const LOW_DOLLARS = 1
export const LOW_SHARE = 0.1

interface KeyInfo {
  data?: { usage?: number; limit?: number | null; limit_remaining?: number | null }
}

export function budgetOf(info: KeyInfo): Budget {
  const data = info.data
  if (!data) return 'unknown'
  if (data.limit === null || data.limit === undefined) return 'ok'
  const remaining = typeof data.limit_remaining === 'number' ? data.limit_remaining : data.limit - (data.usage ?? 0)
  if (remaining <= 0) return 'used up'
  return remaining < LOW_DOLLARS || remaining < data.limit * LOW_SHARE ? 'low' : 'ok'
}

export function createBudgetCheck(key: string | null, fetcher: Fetch, now: () => number): () => Promise<Budget> {
  let cached: { at: number; value: Budget } | null = null
  return async () => {
    if (!key) return 'off'
    if (cached && now() - cached.at < BUDGET_CACHE_MS) return cached.value
    let value: Budget
    try {
      value = await withTimeout(3000, async (signal) => {
        const response = await fetcher(KEY_URL, { headers: { Authorization: `Bearer ${key}` }, signal })
        return response.ok ? budgetOf((await response.json()) as KeyInfo) : 'unknown'
      })
    } catch {
      value = 'unknown'
    }
    cached = { at: now(), value }
    return value
  }
}

// Copied from apps/work/server/google/api.ts (Cue), with Sev's two services: authenticated JSON
// calls to Google APIs, with errors in safe words.
import { isAbort, ServiceError, withTimeout, type Fetch } from '../fetch'

export type GoogleService = 'Calendar' | 'Drive'

export interface GoogleInit {
  readonly method?: string
  /** Sent as JSON. */
  readonly body?: unknown
  /** Sent as is, for uploads (Drive multipart). */
  readonly raw?: { readonly contentType: string; readonly data: string }
}

export async function googleJson<T>(fetcher: Fetch, service: GoogleService, token: string, url: string, init: GoogleInit = {}): Promise<T> {
  const content = init.raw ? { type: init.raw.contentType, data: init.raw.data } : init.body === undefined ? null : { type: 'application/json', data: JSON.stringify(init.body) }
  let response: Response
  try {
    response = await withTimeout(15_000, (signal) =>
      fetcher(url, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(content ? { 'Content-Type': content.type } : {}) },
        ...(content ? { body: content.data } : {}),
        signal,
      }),
    )
  } catch (error: unknown) {
    throw new ServiceError(service, 0, isAbort(error) ? `${service} did not answer` : `${service} could not be reached`)
  }
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string; status?: string } }
  if (!response.ok) {
    if (response.status === 401) throw new ServiceError(service, 401, `${service} refused the sign-in, connect Google again`)
    if (response.status === 403) throw new ServiceError(service, 403, `${service} access denied (${body.error?.status ?? 'check the API is enabled and the scope was allowed'})`)
    if (response.status === 404) throw new ServiceError(service, 404, `${service}: not found`)
    if (response.status === 429) throw new ServiceError(service, 429, `${service} is busy, try again`)
    throw new ServiceError(service, response.status, `${service} error ${response.status}`)
  }
  return body as T
}

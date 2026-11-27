// Google Drive with the drive.file scope: Sev can create files and see only the files it
// created, nothing else in the wearer's Drive. The postmortem draft goes up as HTML and Drive
// converts it to a Google Doc (multipart upload, metadata first, then the media).
// Copied from apps/work/server/google/drive.ts (Cue) createDoc and appFileCount.
// https://developers.google.com/workspace/drive/api/guides/manage-uploads
import { randomToken } from '@headsup/server/pairing'
import { ServiceError, type Fetch } from '../fetch'
import { googleJson } from './api'

export const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink'
export const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files'
export const GOOGLE_DOC = 'application/vnd.google-apps.document'
/** Google's limit for a multipart upload. */
export const MULTIPART_MAX_BYTES = 5 * 1024 * 1024

/** The multipart/related body: JSON metadata, then the HTML. */
export function multipartBody(boundary: string, name: string, html: string): string {
  const meta = JSON.stringify({ name, mimeType: GOOGLE_DOC })
  return [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', meta, `--${boundary}`, 'Content-Type: text/html; charset=UTF-8', '', html, `--${boundary}--`, ''].join('\r\n')
}

/** The Doc as Drive answered: its id, the title Drive stored (shown on the lens and in Slack) and its link. */
export async function createDoc(fetcher: Fetch, token: string, name: string, html: string): Promise<{ id: string; name: string | null; url: string | null }> {
  let boundary = `sev-${randomToken(12)}`
  while (html.includes(boundary)) boundary = `sev-${randomToken(12)}`
  const data = multipartBody(boundary, name.slice(0, 200), html)
  if (Buffer.byteLength(data, 'utf8') > MULTIPART_MAX_BYTES) throw new ServiceError('Drive', 413, 'The postmortem draft is too long for one Google Doc upload')
  const answer = await googleJson<{ id?: string; name?: string; webViewLink?: string }>(fetcher, 'Drive', token, DRIVE_UPLOAD, { method: 'POST', raw: { contentType: `multipart/related; boundary=${boundary}`, data } })
  return { id: answer.id ?? '', name: answer.name?.trim() || null, url: answer.webViewLink ?? null }
}

/** How many files Sev created that are still there (drive.file sees only those). Read-only, for the smoke test. */
export async function appFileCount(fetcher: Fetch, token: string): Promise<number> {
  const params = new URLSearchParams({ pageSize: '100', fields: 'files(id)', q: 'trashed = false' })
  const answer = await googleJson<{ files?: unknown[] }>(fetcher, 'Drive', token, `${DRIVE_FILES}?${params.toString()}`)
  return answer.files?.length ?? 0
}

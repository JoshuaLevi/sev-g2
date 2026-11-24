// Errors in words that are safe for the lens, the phone and the log.
import { MissingEnvError } from '@headsup/server/env'
import { ServiceError } from './fetch'
import { SealMismatch } from './seal'

/** Something the wearer can fix; the message is written for them. */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 422 | 429 = 409,
  ) {
    super(message)
  }
}

export function describe(error: unknown): string {
  if (error instanceof ServiceError || error instanceof MissingEnvError || error instanceof Refusal || error instanceof SealMismatch) return error.message
  // Unknown errors may carry anything (a URL with a token); keep only the class name.
  return `Unexpected ${error instanceof Error ? error.name : 'error'}`
}

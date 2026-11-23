// The one place that talks to the console. The simulator captures console output
// (GET /api/console) and scripts/verify-sim.mjs keys off these markers, so the
// prefix and marker formats are part of the verification contract.

/** Default console prefix; each app passes its own ("[work]", "[risk]", "[odds]"). */
export const LOG_PREFIX = '[app]'

export interface Logger {
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

export function createConsoleLogger(prefix: string = LOG_PREFIX, target: Pick<Console, 'info' | 'warn' | 'error'> = console): Logger {
  return {
    info: (message) => target.info(`${prefix} ${message}`),
    warn: (message) => target.warn(`${prefix} ${message}`),
    error: (message) => target.error(`${prefix} ${message}`),
  }
}

export const READY_MARKER = 'ready'
export const EXIT_MARKER = 'exit dialog requested'

/** Logged after every page that reached the glasses. */
export function screenMarker(screen: string, detail: string): string {
  return `screen=${screen} ${detail}`
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Where the backend lives. Local dev: the server on port 8796. A packaged build gets the
// deployed URL from VITE_API_URL at build time; that origin must also be in app.json.
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8796'
export const LOG_PREFIX = '[sev]'

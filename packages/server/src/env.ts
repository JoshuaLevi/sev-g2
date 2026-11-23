// Reads configuration from environment variables only. Secrets never live in code or git;
// each app documents its variables in .env.example and SETUP.md.

export type Env = Readonly<Record<string, string | undefined>>

export class MissingEnvError extends Error {
  constructor(readonly names: readonly string[]) {
    super(`missing environment variables: ${names.join(', ')} (see .env.example and SETUP.md)`)
  }
}

/** Returns the values, or throws one error that names every missing variable. */
export function requireEnv<K extends string>(env: Env, names: readonly K[]): Record<K, string> {
  const missing = names.filter((n) => !env[n] || env[n]!.trim() === '')
  if (missing.length > 0) throw new MissingEnvError(missing)
  return Object.fromEntries(names.map((n) => [n, env[n]!.trim()])) as Record<K, string>
}

/** Which of these are set, for a setup check that never prints the values. */
export function envStatus(env: Env, names: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(names.map((n) => [n, Boolean(env[n] && env[n]!.trim() !== '')]))
}

export interface EnvSpec {
  /** Without these the real path cannot run. A record prints each group under its name. */
  readonly required: readonly string[] | Readonly<Record<string, readonly string[]>>
  /** Read when set; a record says what happens without each one. Never counted as missing. */
  readonly optional?: readonly string[] | Readonly<Record<string, string>>
  /** Variables that only work together: both set or neither. */
  readonly pairs?: ReadonlyArray<readonly [string, string]>
}

export interface EnvReport {
  /** One line per variable (ok, MISSING or optional), never a value. */
  readonly lines: readonly string[]
  readonly missing: number
}

/** The lines `npm run check:setup` prints: required, optional and pairs, without any value. */
export function envReport(env: Env, spec: EnvSpec): EnvReport {
  const lines: string[] = []
  let missing = 0
  const groups: Array<[string | null, readonly string[]]> = Array.isArray(spec.required) ? [[null, spec.required]] : Object.entries(spec.required)
  for (const [group, names] of groups) {
    if (group) lines.push(`${group}:`)
    for (const [name, set] of Object.entries(envStatus(env, names))) {
      if (!set) missing += 1
      lines.push(`${group ? '  ' : ''}${set ? 'ok      ' : 'MISSING '} ${name}`)
    }
  }
  const optional = spec.optional ?? []
  const notes: Readonly<Record<string, string>> = Array.isArray(optional) ? {} : (optional as Readonly<Record<string, string>>)
  const names = Array.isArray(optional) ? optional : Object.keys(optional)
  for (const [name, set] of Object.entries(envStatus(env, names))) lines.push(`${set ? 'ok      ' : 'optional'} ${name}${set || !notes[name] ? '' : ` (${notes[name]})`}`)
  for (const [a, b] of spec.pairs ?? []) {
    const status = envStatus(env, [a, b])
    if (status[a] !== status[b]) lines.push(`WARNING  set both ${a} and ${b}, or neither`)
  }
  lines.push(missing === 0 ? 'All required variables are set.' : `${missing} required variable(s) missing; see SETUP.md.`)
  return { lines, missing }
}

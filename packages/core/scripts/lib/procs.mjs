// Starts and stops the dev server and the simulator for verify-sim and record-demo.
// Only ever touches processes this script started: each child gets its own
// process group, and cleanup kills exactly those groups. Ports that are
// already taken are reported, never freed by force (other agents use 5173,
// 8787 and 9321 on this machine).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The app folder the dev server runs in; set it with setProjectRoot() before starting anything. */
export let PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const started = []

export function setProjectRoot(dir) {
  PROJECT_ROOT = dir
}

/** Resolves a package from the app folder, falling back to the hoisted workspace root. */
function resolveFrom(id) {
  return createRequire(resolve(PROJECT_ROOT, 'package.json')).resolve(id)
}

export const sleep = ms => new Promise(done => setTimeout(done, ms))

export function portInUse(port) {
  return new Promise(done => {
    const socket = createConnection({ port, host: '127.0.0.1' })
    socket.once('connect', () => (socket.destroy(), done(true)))
    socket.once('error', () => done(false))
  })
}

/** Starts any command in the app folder as a managed child (stopped by stopAll). */
export function startCommand(name, command, args, env = {}) {
  return launch(name, command, args, env)
}

function launch(name, command, args, env = {}) {
  const child = spawn(command, args, { cwd: PROJECT_ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  const tail = []
  const keep = chunk => (tail.push(String(chunk)), tail.splice(0, Math.max(0, tail.length - 40)))
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const entry = { name, child, tail, exited: false }
  child.once('exit', () => (entry.exited = true))
  started.push(entry)
  return entry
}

export function startDevServer(port) {
  const vite = resolve(dirname(resolveFrom('vite/package.json')), 'bin/vite.js')
  return launch('dev server', process.execPath, [vite, '--port', String(port), '--strictPort'])
}

export function startSimulator(url, automationPort) {
  // Spawn the platform binary itself, not the npm wrapper: the wrapper blocks
  // in execFileSync, so killing it would orphan the real simulator.
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const binary = resolveFrom(`@evenrealities/sim-${process.platform}-${process.arch}/bin/evenhub-simulator${suffix}`)
  return launch('simulator', binary, [url, '--automation-port', String(automationPort), '--no-aid'])
}

export async function waitFor(what, probe, timeoutMs, entry) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (entry?.exited) throw new Error(`${entry.name} exited while waiting for ${what}:\n${entry.tail.join('')}`)
    if (await probe().catch(() => false)) return
    await sleep(250)
  }
  throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}${entry ? `\n${entry.tail.join('')}` : ''}`)
}

function killGroup(entry, signal) {
  if (entry.exited || entry.child.pid === undefined) return
  try {
    process.kill(-entry.child.pid, signal)
  } catch (error) {
    if (error.code !== 'ESRCH') process.stderr.write(`could not stop ${entry.name}: ${error.message}\n`)
  }
}

/** Stops everything this script started. Safe to call more than once. */
export async function stopAll() {
  started.forEach(entry => killGroup(entry, 'SIGTERM'))
  const deadline = Date.now() + 3000
  while (started.some(entry => !entry.exited) && Date.now() < deadline) await sleep(100)
  started.forEach(entry => killGroup(entry, 'SIGKILL'))
}

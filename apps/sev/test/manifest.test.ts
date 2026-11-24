// The Slack manifest asks for exactly the scopes the server requests and the events it handles.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { USER_SCOPES } from '../server/slack/oauth'

const manifest = readFileSync(new URL('../slack-manifest.yml', import.meta.url), 'utf8')
/** The YAML without its comment lines. */
const body = manifest.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n')

describe('slack manifest', () => {
  it('has the user scopes of the OAuth request and no bot scopes', () => {
    const user = (body.split('    user:\n')[1] ?? '').split('\nsettings:')[0]!
    expect([...user.matchAll(/- (\S+)/g)].map((m) => m[1])).toEqual([...USER_SCOPES])
    expect(body).not.toMatch(/^\s+bot:/m)
    expect(body).not.toContain('im:history')
  })

  it('subscribes the user message events and points at the server routes', () => {
    expect(manifest).toContain('request_url: https://headsup-sev.vercel.app/api/slack/events')
    expect(manifest).toContain('- https://headsup-sev.vercel.app/api/slack/callback')
    expect(manifest).toMatch(/user_events:\n\s+- message\.channels\n\s+- message\.groups/)
    expect(manifest).toContain('socket_mode_enabled: false')
    expect(manifest).toContain('token_rotation_enabled: false')
  })

  it('keeps the description within Slack limits (140; long description 175-4000)', () => {
    const description = /^ {2}description: (.+)$/m.exec(manifest)![1]!
    const long = /long_description: "(.+)"$/m.exec(manifest)![1]!
    expect(description.length).toBeLessThanOrEqual(140)
    expect(long.length).toBeGreaterThanOrEqual(175)
    expect(long.length).toBeLessThanOrEqual(4000)
  })
})

describe('slack manifest, step 1', () => {
  it('is the full manifest without the event subscription, nothing else', () => {
    const step1 = readFileSync(new URL('../slack-manifest-step1.yml', import.meta.url), 'utf8')
    const yaml = (text: string) => text.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n')
    const withoutEvents = yaml(manifest).replace(/ {2}event_subscriptions:\n(?: {4}.*\n)+/, '')
    expect(yaml(step1)).toBe(withoutEvents)
    expect(step1).not.toContain('request_url')
    expect(step1).toContain('- https://headsup-sev.vercel.app/api/slack/callback')
  })
})

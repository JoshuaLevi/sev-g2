import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_GATE, mayHoldSpeech, measureLevel, readWavPcm } from '../src/audio'
import { cleanTranscript, createOpenRouter, NOTHING_HEARD, requestBody, TRANSCRIBE_PROMPT } from '../src/openrouter'

const RATE = 16_000

/** A 16-bit PCM WAV around the samples, written here so the test does not trust the code it checks. */
function wav(samples: ArrayLike<number>, { rate = RATE, channels = 1, bits = 16, dataSize }: { rate?: number; channels?: number; bits?: number; dataSize?: number } = {}): Uint8Array {
  const bytes = samples.length * 2
  const out = new Uint8Array(44 + bytes)
  const v = new DataView(out.buffer)
  const tag = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)))
  tag(0, 'RIFF')
  v.setUint32(4, 36 + bytes, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * channels * 2, true)
  v.setUint16(32, channels * 2, true)
  v.setUint16(34, bits, true)
  tag(36, 'data')
  v.setUint32(40, dataSize ?? bytes, true)
  for (let i = 0; i < samples.length; i += 1) v.setInt16(44 + i * 2, samples[i]!, true)
  return out
}

const seconds = (s: number) => Math.round(s * RATE)
const silence = (s: number) => new Int16Array(seconds(s))
const tone = (s: number, amplitude: number, hz = 220) => Int16Array.from({ length: seconds(s) }, (_, i) => Math.round(amplitude * Math.sin((2 * Math.PI * hz * i) / RATE)))
/** Room noise: a fixed pseudo-random hiss, so the test is the same on every run. */
function hiss(s: number, amplitude: number): Int16Array {
  let x = 12345
  return Int16Array.from({ length: seconds(s) }, () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return Math.round(((x / 2147483648) * 2 - 1) * amplitude)
  })
}
const join = (...parts: Int16Array[]) => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

describe('speech gate', () => {
  it('reads the PCM of a 16-bit WAV and refuses other files', () => {
    const pcm = readWavPcm(wav([1, -2, 3]))
    expect(pcm).toMatchObject({ sampleRate: RATE, channels: 1 })
    expect(Array.from(pcm!.samples)).toEqual([1, -2, 3])
    expect(readWavPcm(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(readWavPcm(wav([1, 2], { bits: 8 }))).toBeNull()
    // A streaming writer's 0 size and a size past the end both read what is there.
    expect(readWavPcm(wav([5, 6], { dataSize: 0 }))!.samples.length).toBe(2)
    expect(readWavPcm(wav([5, 6], { dataSize: 1000 }))!.samples.length).toBe(2)
  })

  it('calls pure silence, room hiss and a single click silent', () => {
    expect(mayHoldSpeech(wav(silence(2)))).toBe(false)
    expect(measureLevel(readWavPcm(wav(silence(1)))!)).toEqual({ peak: 0, rms: 0, loudMs: 0, ms: 1000 })
    expect(mayHoldSpeech(wav(hiss(2, 120)))).toBe(false)
    const click = silence(1)
    click.set([30_000, -30_000, 30_000], 8000)
    expect(mayHoldSpeech(wav(click))).toBe(false)
    expect(mayHoldSpeech(wav(new Int16Array(0)))).toBe(false)
  })

  it('lets a voice through, also a short quiet one after silence', () => {
    expect(mayHoldSpeech(wav(tone(0.5, 8000)))).toBe(true)
    expect(mayHoldSpeech(wav(join(silence(1), tone(0.15, 700), silence(0.5))))).toBe(true)
    expect(mayHoldSpeech(wav(join(hiss(1, 120), tone(0.3, 3000, 180))))).toBe(true)
    const level = measureLevel(readWavPcm(wav(tone(1, 8000)))!)
    expect(level.peak).toBeGreaterThan(7900)
    expect(level.loudMs).toBeGreaterThanOrEqual(1000 - 1)
    // Stereo: frames span both channels, time counts per channel.
    expect(measureLevel(readWavPcm(wav(join(tone(0.5, 8000), tone(0.5, 8000)), { channels: 2 }))!, DEFAULT_GATE).ms).toBe(500)
  })

  it('passes files it cannot read to the model instead of dropping them', () => {
    expect(mayHoldSpeech(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

describe('transcribe', () => {
  const reply = (status: number, content: unknown) => ({ ok: status < 300, status, json: async () => ({ choices: [{ message: { content } }] }) })

  it('answers "nothing heard" for silence without calling the model', async () => {
    const fetcher = vi.fn(async () => reply(200, 'The first thing you need to do is to make sure that you have a good understanding of the basics.'))
    const result = await createOpenRouter('K', fetcher).transcribe(wav(silence(2)))
    expect(result).toEqual({ ok: false, nothingHeard: true, message: NOTHING_HEARD })
    expect(NOTHING_HEARD).toBe("Didn't catch that")
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sends speech with the no-guessing prompt, and treats an empty or placeholder answer as nothing heard', async () => {
    for (const [answer, expected] of [
      ['Close half.', { ok: true, text: 'Close half.' }],
      ['"stop at 58,500"', { ok: true, text: 'stop at 58,500' }],
      ['', { ok: false, nothingHeard: true, message: NOTHING_HEARD }],
      ['[silence]', { ok: false, nothingHeard: true, message: NOTHING_HEARD }],
      ['...', { ok: false, nothingHeard: true, message: NOTHING_HEARD }],
    ] as const) {
      const fetcher = vi.fn(async () => reply(200, answer))
      expect(await createOpenRouter('K', fetcher).transcribe(wav(tone(0.5, 8000)), 'Trading commands')).toEqual(expected)
      const body = JSON.parse((fetcher.mock.calls[0] as unknown as [string, { body: string }])[1].body)
      expect(body.messages[0].content).toBe(`${TRANSCRIBE_PROMPT} Context: Trading commands`)
      expect(body.temperature).toBe(0)
    }
    expect(TRANSCRIBE_PROMPT).toContain('empty string')
  })

  it('keeps failures apart from silence', async () => {
    const result = await createOpenRouter('SECRET', async () => reply(429, null)).transcribe(wav(tone(0.5, 8000)))
    expect(result).toEqual({ ok: false, nothingHeard: false, message: 'OpenRouter is busy, try again' })
    expect(JSON.stringify(result)).not.toContain('SECRET')
  })

  it('cleans quotes and placeholders but keeps real one-word commands', () => {
    expect(cleanTranscript(' “Close all” ')).toBe('Close all')
    expect(cleanTranscript('(no speech)')).toBe('')
    expect(cleanTranscript('Silence.')).toBe('')
    expect(cleanTranscript('none')).toBe('none')
    expect(cleanTranscript('nothing')).toBe('nothing')
  })
})

describe('chat request fields', () => {
  it('adds client-wide and per-call fields, which never replace model or messages', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) }))
    const ai = createOpenRouter('K', fetcher, 'Test', { extra: { provider: { data_collection: 'deny' } } })
    await ai.chat([{ role: 'user', content: 'hi' }], { extra: { model: 'evil/model', transforms: [] }, temperature: null })
    const body = JSON.parse((fetcher.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body).toMatchObject({ provider: { data_collection: 'deny' }, transforms: [], model: 'google/gemini-3.1-flash-lite', messages: [{ role: 'user', content: 'hi' }] })
    expect('temperature' in body).toBe(false)
    await ai.transcribe(wav(tone(0.5, 8000)))
    expect(JSON.parse((fetcher.mock.calls[1] as unknown as [string, { body: string }])[1].body).provider).toEqual({ data_collection: 'deny' })
  })

  it('keeps 0.2 as the default temperature', () => {
    expect(requestBody([], {}).temperature).toBe(0.2)
    expect(requestBody([], { temperature: 0.7 }).temperature).toBe(0.7)
    expect(requestBody([], { json: true }).response_format).toEqual({ type: 'json_object' })
  })
})

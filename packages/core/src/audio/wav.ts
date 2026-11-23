// WAV from the G2 microphone: PCM 16 kHz, signed 16-bit little-endian, mono. Pure.

export const SAMPLE_RATE = 16_000
/** What the lens shows for a recording without words. Same words as NOTHING_HEARD in @headsup/server/openrouter. */
export const NOTHING_HEARD = "Didn't catch that"
const HEADER_BYTES = 44

export function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** A RIFF/WAVE file around raw PCM (16-bit mono). An odd trailing byte is dropped. */
export function pcmToWav(pcm: Uint8Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const data = pcm.length - (pcm.length % 2)
  const out = new Uint8Array(HEADER_BYTES + data)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string) => [...text].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)))
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + data, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  view.setUint32(40, data, true)
  out.set(pcm.subarray(0, data), HEADER_BYTES)
  return out
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Seconds of audio in a PCM buffer. */
export function pcmSeconds(pcm: Uint8Array, sampleRate = SAMPLE_RATE): number {
  return pcm.length / 2 / sampleRate
}

// A level gate for spoken commands, run before the audio goes to a model. Audio models do not
// answer "nothing" for silence: in a smoke test google/gemini-3.1-flash-lite turned pure silence
// into "The first thing you need to do is to make sure that you have a good understanding of
// the basics." So the server measures the PCM first and only sends audio with enough loud
// 20 ms frames to hold a word. Pure; reads any 16-bit PCM WAV (the glasses send 16 kHz mono).

export interface WavPcm {
  readonly sampleRate: number
  readonly channels: number
  /** Signed 16-bit samples, interleaved when there is more than one channel. */
  readonly samples: Int16Array
}

export interface Level {
  /** Largest absolute sample, 0-32768. */
  readonly peak: number
  /** Root mean square over the whole clip. */
  readonly rms: number
  /** Milliseconds in frames whose RMS reaches the loud threshold. */
  readonly loudMs: number
  readonly ms: number
}

export interface SpeechGate {
  /** RMS a 20 ms frame needs to count as loud. 200 is about -44 dBFS: far below a voice near the mic (macOS speech scaled down 20 dB still has 400 of 730 ms over it), above a quiet room. */
  readonly frameRms: number
  /** Loud time a clip needs before it may hold speech. One short syllable is about 100 ms. */
  readonly minLoudMs: number
}

export const DEFAULT_GATE: SpeechGate = { frameRms: 200, minLoudMs: 100 }
const FRAME_MS = 20

const ascii = (bytes: Uint8Array, at: number): string => String.fromCharCode(bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0, bytes[at + 3] ?? 0)

/** The PCM inside a RIFF/WAVE file, or null when it is not 16-bit PCM. Tolerates a data size that runs past the end. */
export function readWavPcm(wav: Uint8Array): WavPcm | null {
  if (wav.length < 12 || ascii(wav, 0) !== 'RIFF' || ascii(wav, 8) !== 'WAVE') return null
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  let format: { sampleRate: number; channels: number } | null = null
  let at = 12
  while (at + 8 <= wav.length) {
    const id = ascii(wav, at)
    const size = view.getUint32(at + 4, true)
    const body = at + 8
    if (id === 'fmt ' && body + 16 <= wav.length) {
      const audioFormat = view.getUint16(body, true)
      const bits = view.getUint16(body + 14, true)
      if (audioFormat !== 1 || bits !== 16) return null
      format = { channels: Math.max(1, view.getUint16(body + 2, true)), sampleRate: view.getUint32(body + 4, true) }
    } else if (id === 'data') {
      if (!format || format.sampleRate === 0) return null
      // Streaming writers leave the size at 0 or 0xFFFFFFFF: then the data runs to the end.
      const end = size === 0 || size === 0xffffffff ? wav.length : Math.min(wav.length, body + size)
      const count = Math.floor((end - body) / 2)
      const samples = new Int16Array(count)
      for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(body + i * 2, true)
      return { ...format, samples }
    }
    at = body + size + (size % 2)
  }
  return null
}

export function measureLevel(pcm: WavPcm, gate: SpeechGate = DEFAULT_GATE): Level {
  const { samples, sampleRate, channels } = pcm
  const frame = Math.max(1, Math.round((sampleRate * channels * FRAME_MS) / 1000))
  let peak = 0
  let total = 0
  let loudFrames = 0
  for (let start = 0; start < samples.length; start += frame) {
    const end = Math.min(samples.length, start + frame)
    let sum = 0
    for (let i = start; i < end; i += 1) {
      const s = samples[i]!
      sum += s * s
      const a = Math.abs(s)
      if (a > peak) peak = a
    }
    total += sum
    // A short last frame counts in proportion, so a clip cut mid-word is not favoured.
    if (Math.sqrt(sum / (end - start)) >= gate.frameRms) loudFrames += (end - start) / frame
  }
  const ms = (samples.length / channels / sampleRate) * 1000
  return { peak, rms: samples.length > 0 ? Math.sqrt(total / samples.length) : 0, loudMs: loudFrames * FRAME_MS, ms }
}

/** False for silence or near-silence; null when the file is not 16-bit PCM WAV (then the model decides). */
export function mayHoldSpeech(wav: Uint8Array, gate: SpeechGate = DEFAULT_GATE): boolean | null {
  const pcm = readWavPcm(wav)
  if (!pcm) return null
  return measureLevel(pcm, gate).loudMs >= gate.minLoudMs
}

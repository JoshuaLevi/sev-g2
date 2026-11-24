// Voice input for one update: the G2 microphones (PCM 16 kHz mono) wrapped as WAV for the
// server, or in DEMO a scripted sentence so the flow runs in the simulator without a mic.
// The same small capture other apps in this repo use; a candidate for packages/core.
import { concatBytes, NOTHING_HEARD, pcmToWav } from '@headsup/core/audio/wav'
import type { MicPort } from '@headsup/core/glasses/mic'

export type Captured = { readonly kind: 'wav'; readonly wav: Uint8Array; readonly seconds: number } | { readonly kind: 'text'; readonly text: string } | { readonly kind: 'none'; readonly message: string }

export interface Capture {
  start(): Promise<boolean>
  finish(): Promise<Captured>
  cancel(): void
}

/** Under a quarter second of audio is a slip of the finger, not an update. */
export const MIN_PCM_BYTES = 8000

export function micCapture(mic: MicPort): Capture {
  const chunks: Uint8Array[] = []
  let stopListening: (() => void) | null = null
  const stop = () => {
    stopListening?.()
    stopListening = null
    void mic.stop().catch(() => undefined)
  }
  return {
    async start() {
      stopListening = mic.onPcm((pcm) => chunks.push(pcm))
      const ok = await mic.start().catch(() => false)
      if (!ok) stop()
      return ok
    },
    async finish() {
      stop()
      const pcm = concatBytes(chunks)
      if (pcm.length < MIN_PCM_BYTES) return { kind: 'none', message: NOTHING_HEARD }
      return { kind: 'wav', wav: pcmToWav(pcm), seconds: pcm.length / 32_000 }
    },
    cancel: stop,
  }
}

export function scriptedCapture(text: string): Capture {
  return { start: async () => true, finish: async () => ({ kind: 'text', text }), cancel: () => undefined }
}

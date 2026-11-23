// MicPort on top of the Even app bridge: audioControl opens the G2 microphones (needs the
// "g2-microphone" permission), PCM arrives as audioEvent on the shared event stream.
import { AudioInputSource, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

/** The G2 microphones: PCM 16 kHz, 16-bit, mono, while open. */
export interface MicPort {
  start(): Promise<boolean>
  stop(): Promise<void>
  onPcm(listener: (pcm: Uint8Array) => void): () => void
}

export interface MicBridge {
  audioControl(isOpen: boolean, source?: AudioInputSource): Promise<boolean>
  onEvenHubEvent(callback: (event: EvenHubEvent) => void): () => void
}

/** The host may hand PCM over as bytes, a number list or base64 after JSON. */
export function toPcmBytes(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw
  if (Array.isArray(raw)) return Uint8Array.from(raw.filter((n): n is number => typeof n === 'number'))
  if (typeof raw === 'string' && raw.length > 0) {
    try {
      return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
    } catch {
      return null
    }
  }
  return null
}

export function bridgeMic(bridge: MicBridge): MicPort {
  return {
    start: () => bridge.audioControl(true, AudioInputSource.Glasses).catch(() => false),
    stop: () => bridge.audioControl(false).then(() => undefined, () => undefined),
    onPcm(listener) {
      return bridge.onEvenHubEvent((event) => {
        const pcm = toPcmBytes(event.audioEvent?.audioPcm)
        if (pcm && pcm.length > 0) listener(pcm)
      })
    },
  }
}

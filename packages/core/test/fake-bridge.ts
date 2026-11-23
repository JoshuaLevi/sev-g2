// Recording fake of the SDK bridge surface the renderer uses.
import {
  ImageRawDataUpdateResult,
  StartUpPageCreateResult,
  type CreateStartUpPageContainer,
  type ImageRawDataUpdate,
  type RebuildPageContainer,
  type TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import type { BridgePort } from '../src/glasses/bridge-port'

export type Call =
  | { method: 'create'; payload: CreateStartUpPageContainer }
  | { method: 'rebuild'; payload: RebuildPageContainer }
  | { method: 'upgrade'; payload: TextContainerUpgrade }
  | { method: 'image'; payload: ImageRawDataUpdate }
  | { method: 'shutdown'; payload: number | undefined }

export interface FakeBridge extends BridgePort {
  readonly calls: Call[]
  createResult: StartUpPageCreateResult
  rebuildResult: boolean
  upgradeResult: boolean
  imageResult: ImageRawDataUpdateResult
  shutdownResult: boolean
  /** Number of bridge calls running at the same moment, to prove serialization. */
  maxConcurrent: number
  /** Milliseconds each fake call takes. */
  latencyMs: number
}

export function createFakeBridge(): FakeBridge {
  let running = 0
  const fake: FakeBridge = {
    calls: [],
    createResult: StartUpPageCreateResult.success,
    rebuildResult: true,
    upgradeResult: true,
    imageResult: ImageRawDataUpdateResult.success,
    shutdownResult: true,
    maxConcurrent: 0,
    latencyMs: 1,
    createStartUpPageContainer: (payload) => record({ method: 'create', payload }, () => fake.createResult),
    rebuildPageContainer: (payload) => record({ method: 'rebuild', payload }, () => fake.rebuildResult),
    textContainerUpgrade: (payload) => record({ method: 'upgrade', payload }, () => fake.upgradeResult),
    updateImageRawData: (payload) => record({ method: 'image', payload }, () => fake.imageResult),
    shutDownPageContainer: (payload) => record({ method: 'shutdown', payload }, () => fake.shutdownResult),
  }

  async function record<T>(call: Call, result: () => T): Promise<T> {
    running += 1
    fake.maxConcurrent = Math.max(fake.maxConcurrent, running)
    fake.calls.push(call)
    await new Promise((resolve) => setTimeout(resolve, fake.latencyMs))
    running -= 1
    return result()
  }

  return fake
}

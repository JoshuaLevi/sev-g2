// The slice of EvenAppBridge the renderer needs. EvenAppBridge satisfies it
// structurally; tests pass a recording fake. Signatures copied from
// node_modules/@evenrealities/even_hub_sdk/dist/index.d.ts (0.0.16).
import type {
  CreateStartUpPageContainer,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'

export interface BridgePort {
  createStartUpPageContainer(container: CreateStartUpPageContainer): Promise<StartUpPageCreateResult>
  rebuildPageContainer(container: RebuildPageContainer): Promise<boolean>
  textContainerUpgrade(container: TextContainerUpgrade): Promise<boolean>
  updateImageRawData(data: ImageRawDataUpdate): Promise<ImageRawDataUpdateResult>
  shutDownPageContainer(exitMode?: number): Promise<boolean>
}

// Declarative description of one glasses page. Screen builders return these,
// the renderer turns them into SDK calls. Nothing in here touches the SDK.

export const CANVAS_WIDTH = 576
export const CANVAS_HEIGHT = 288

/** Text brightness levels supported by `textColor` (SDK 0.0.14+). */
export type Brightness = 0 | 1 | 2 | 3 | 4

interface BoxSpec {
  readonly id: number
  /** Max 16 characters, unique per page. Must match exactly on upgrades. */
  readonly name: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /**
   * zOrderIndex: higher renders in front (SDK 0.0.12+). All or nothing per page, unique values.
   * Without it, containers stack in declaration order and an image paints over text below it.
   */
  readonly z?: number
}

export interface TextSpec extends BoxSpec {
  readonly kind: 'text'
  readonly content: string
  readonly capture: boolean
  readonly padding: number
  readonly brightness: Brightness
}

export interface ListSpec extends BoxSpec {
  readonly kind: 'list'
  readonly items: readonly string[]
  readonly capture: boolean
  readonly padding: number
}

export interface ImageSpec extends BoxSpec {
  readonly kind: 'image'
  /** Key of the frame to show. Changing only the key sends new pixels, no rebuild. */
  readonly imageKey: string
}

export type ContainerSpec = TextSpec | ListSpec | ImageSpec

export interface MenuItemSpec {
  /** Non-zero, unique within the menu. */
  readonly id: number
  /** Max 32 UTF-8 bytes. */
  readonly label: string
}

export interface ScreenSpec {
  readonly name: string
  readonly containers: readonly ContainerSpec[]
  /** Sent again on every rebuild, otherwise the OS drops it. */
  readonly menu: readonly MenuItemSpec[]
}

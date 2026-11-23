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

/** A frame around a text container. A border is part of the layout: adding or removing one rebuilds the page. */
export interface BorderSpec {
  /** Pixels. Use 3 or more on the lens: thinner lines vanish on the waveguide. */
  readonly width: number
  /**
   * SDK Border_Color. Seen in simulator 0.9.5: 15 draws a full-brightness frame. Other values are
   * not checked yet. The frame takes room inside the box: keep height - 2 * width - 2 * padding at
   * 27 px or more, or the firmware shows a scroll bar.
   */
  readonly color: number
  readonly radius?: number
}

export interface TextSpec extends BoxSpec {
  readonly kind: 'text'
  readonly content: string
  readonly capture: boolean
  readonly padding: number
  readonly brightness: Brightness
  readonly border?: BorderSpec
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

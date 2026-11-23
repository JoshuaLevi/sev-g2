// ScreenSpec -> SDK container models. Field names verified against
// node_modules/@evenrealities/even_hub_sdk/dist/index.d.ts (0.0.16).
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import type { ImageSpec, ListSpec, ScreenSpec, TextSpec } from '../screens/spec'

/** zOrderIndex is all-or-nothing per page, so it is only sent when the spec carries one. */
function zOrder(spec: { readonly z?: number }): { zOrderIndex?: number } {
  return spec.z === undefined ? {} : { zOrderIndex: spec.z }
}

function toText(spec: TextSpec): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: spec.x,
    yPosition: spec.y,
    width: spec.width,
    height: spec.height,
    borderWidth: spec.border?.width ?? 0,
    ...(spec.border ? { borderColor: spec.border.color, borderRadius: spec.border.radius ?? 0 } : {}),
    paddingLength: spec.padding,
    containerID: spec.id,
    containerName: spec.name,
    content: spec.content,
    isEventCapture: spec.capture ? 1 : 0,
    textColor: spec.brightness,
    ...zOrder(spec),
  })
}

function toList(spec: ListSpec): ListContainerProperty {
  return new ListContainerProperty({
    xPosition: spec.x,
    yPosition: spec.y,
    width: spec.width,
    height: spec.height,
    borderWidth: 0,
    paddingLength: spec.padding,
    containerID: spec.id,
    containerName: spec.name,
    isEventCapture: spec.capture ? 1 : 0,
    ...zOrder(spec),
    itemContainer: new ListItemContainerProperty({
      itemCount: spec.items.length,
      itemWidth: spec.width - 2 * spec.padding,
      isItemSelectBorderEn: 1,
      itemName: [...spec.items],
    }),
  })
}

/** Image containers start empty: pixels cannot travel with create or rebuild. */
function toImage(spec: ImageSpec): ImageContainerProperty {
  return new ImageContainerProperty({
    xPosition: spec.x,
    yPosition: spec.y,
    width: spec.width,
    height: spec.height,
    containerID: spec.id,
    containerName: spec.name,
    ...zOrder(spec),
  })
}

function toMenu(spec: ScreenSpec): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: spec.menu.map((item) => new MenuItemProperty({ itemName: item.label, itemID: item.id })),
  })
}

interface PageFields {
  readonly containerTotalNum: number
  readonly textObject?: TextContainerProperty[]
  readonly listObject?: ListContainerProperty[]
  readonly imageObject?: ImageContainerProperty[]
  readonly menuObject?: MenuContainerProperty
}

function pageFields(spec: ScreenSpec): PageFields {
  const textObject = spec.containers.filter((c): c is TextSpec => c.kind === 'text').map(toText)
  const listObject = spec.containers.filter((c): c is ListSpec => c.kind === 'list').map(toList)
  const imageObject = spec.containers.filter((c): c is ImageSpec => c.kind === 'image').map(toImage)
  return {
    containerTotalNum: spec.containers.length,
    ...(textObject.length > 0 ? { textObject } : {}),
    ...(listObject.length > 0 ? { listObject } : {}),
    ...(imageObject.length > 0 ? { imageObject } : {}),
    ...(spec.menu.length > 0 ? { menuObject: toMenu(spec) } : {}),
  }
}

export function toStartUpPage(spec: ScreenSpec): CreateStartUpPageContainer {
  return new CreateStartUpPageContainer(pageFields(spec))
}

export function toRebuildPage(spec: ScreenSpec): RebuildPageContainer {
  return new RebuildPageContainer(pageFields(spec))
}

/** containerID and containerName must both match the live page or the upgrade is a silent no-op. */
export function toTextUpgrade(spec: TextSpec): TextContainerUpgrade {
  return new TextContainerUpgrade({ containerID: spec.id, containerName: spec.name, content: spec.content, textColor: spec.brightness })
}

export function toImageUpdate(spec: ImageSpec, bytes: Uint8Array): ImageRawDataUpdate {
  return new ImageRawDataUpdate({ containerID: spec.id, containerName: spec.name, imageData: bytes })
}

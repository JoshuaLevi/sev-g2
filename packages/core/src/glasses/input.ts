// Event envelopes from the glasses -> gestures. Pure.
//
// CLICK_EVENT is 0 and protobuf drops zero values on the wire, so a single press
// arrives as an envelope with NO eventType field. The default is resolved inside
// the envelope check, never by flattening `sysEvent?.eventType ?? CLICK`.
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type Gesture =
  | { readonly type: 'tap' }
  | { readonly type: 'doubleTap' }
  | { readonly type: 'swipe'; readonly dir: 'up' | 'down' }
  | { readonly type: 'menu'; readonly itemId: number }
  | { readonly type: 'select'; readonly index: number }
  | { readonly type: 'exit' }
  /** A sustained press starts and ends (LONG_PRESS_EVENT, LONG_PRESS_RELEASE_EVENT); only for apps that ask for holds. */
  | { readonly type: 'holdStart' }
  | { readonly type: 'holdEnd' }
  /** Not a gesture. `foreground`: the wearer left the app (exit) or came back (enter). */
  | { readonly type: 'activity'; readonly foreground?: 'enter' | 'exit' }

interface Envelope {
  readonly eventType?: OsEventTypeList
}

function typeOf(envelope: Envelope | undefined): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

const ACTIVITY: readonly OsEventTypeList[] = [
  OsEventTypeList.LONG_PRESS_EVENT,
  OsEventTypeList.LONG_PRESS_RELEASE_EVENT,
  OsEventTypeList.FOREGROUND_ENTER_EVENT,
  OsEventTypeList.FOREGROUND_EXIT_EVENT,
  OsEventTypeList.IMU_DATA_REPORT,
]

export interface MapOptions {
  /**
   * Deliver a long press and its release as holdStart and holdEnd. Off by default: they stay
   * activity, as before. Simulator 0.9.5 sends both (automation long_press, long_press_release).
   */
  readonly holds?: boolean
}

export function mapHubEvent(event: EvenHubEvent, options: MapOptions = {}): Gesture | null {
  // Menu selections bypass isEventCapture and arrive on their own field.
  if (event.menuItemClickEvent) {
    const id = event.menuItemClickEvent.itemID ?? 0
    return id > 0 ? { type: 'menu', itemId: id } : null
  }
  const sys = event.sysEvent?.eventType
  if (sys === OsEventTypeList.SYSTEM_EXIT_EVENT || sys === OsEventTypeList.ABNORMAL_EXIT_EVENT) return { type: 'exit' }

  const types = [typeOf(event.sysEvent), typeOf(event.textEvent), typeOf(event.listEvent)]
  const has = (t: OsEventTypeList): boolean => types.includes(t)
  if (has(OsEventTypeList.DOUBLE_CLICK_EVENT)) return { type: 'doubleTap' }
  if (has(OsEventTypeList.SCROLL_TOP_EVENT)) return { type: 'swipe', dir: 'up' }
  if (has(OsEventTypeList.SCROLL_BOTTOM_EVENT)) return { type: 'swipe', dir: 'down' }
  if (has(OsEventTypeList.FOREGROUND_EXIT_EVENT)) return { type: 'activity', foreground: 'exit' }
  if (has(OsEventTypeList.FOREGROUND_ENTER_EVENT)) return { type: 'activity', foreground: 'enter' }
  if (options.holds && has(OsEventTypeList.LONG_PRESS_EVENT)) return { type: 'holdStart' }
  if (options.holds && has(OsEventTypeList.LONG_PRESS_RELEASE_EVENT)) return { type: 'holdEnd' }
  if (ACTIVITY.some(has)) return { type: 'activity' }
  if (typeOf(event.listEvent) === OsEventTypeList.CLICK_EVENT) {
    const raw = event.listEvent?.currentSelectItemIndex ?? 0
    return { type: 'select', index: Number.isInteger(raw) && raw >= 0 ? raw : 0 }
  }
  if (has(OsEventTypeList.CLICK_EVENT)) return { type: 'tap' }
  return null
}

/** Real hardware reports one gesture twice 50-100 ms apart; a long swipe can fire several scrolls. */
export const DUPLICATE_MS = 150
export const SWIPE_REPEAT_MS = 280
/** A tap right after the page structure changed was meant for the previous page. */
export const AFTER_SCREEN_CHANGE_MS = 350
/** A hold this soon after a tap is the system menu gesture (tap, then hold), not a hold for the app. */
export const MENU_HOLD_MS = 500

export interface GestureFilter {
  readonly lastKey: string | null
  readonly lastAt: number
  readonly screenChangedAt: number
  /** The last hold was the menu gesture: its release is dropped too. */
  readonly menuHold?: boolean
}

export const initialFilter: GestureFilter = { lastKey: null, lastAt: -Infinity, screenChangedAt: -Infinity }

const keyOf = (g: Gesture): string => (g.type === 'swipe' ? `swipe-${g.dir}` : g.type === 'menu' ? `menu-${g.itemId}` : g.type)

/** Pure: decides whether a gesture counts, and returns the next filter state. */
export function admit(filter: GestureFilter, gesture: Gesture, at: number): { readonly pass: boolean; readonly filter: GestureFilter } {
  if (gesture.type === 'exit' || gesture.type === 'activity') return { pass: true, filter }
  if (gesture.type === 'holdStart' && filter.lastKey === 'tap' && at - filter.lastAt < MENU_HOLD_MS) return { pass: false, filter: { ...filter, menuHold: true } }
  if (gesture.type === 'holdEnd' && filter.menuHold) return { pass: false, filter: { ...filter, menuHold: false } }
  const key = keyOf(gesture)
  const next = { ...filter, lastKey: key, lastAt: at }
  const gap = at - filter.lastAt
  if (key === filter.lastKey && gap < (gesture.type === 'swipe' ? SWIPE_REPEAT_MS : DUPLICATE_MS)) return { pass: false, filter }
  if ((gesture.type === 'tap' || gesture.type === 'select') && at - filter.screenChangedAt < AFTER_SCREEN_CHANGE_MS) return { pass: false, filter: next }
  return { pass: true, filter: next }
}

export function markScreenChange(filter: GestureFilter, at: number): GestureFilter {
  return { ...filter, screenChangedAt: at }
}

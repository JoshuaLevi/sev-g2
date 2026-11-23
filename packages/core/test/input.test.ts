import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { describe, expect, it } from 'vitest'
import { admit, initialFilter, mapHubEvent, markScreenChange, MENU_HOLD_MS, type Gesture } from '../src/glasses/input'

const ev = (e: Record<string, unknown>) => e as unknown as EvenHubEvent

describe('mapHubEvent', () => {
  it.each([
    ['a press without eventType (protobuf drops 0)', { textEvent: {} }, { type: 'tap' }],
    ['an explicit click on sysEvent', { sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } }, { type: 'tap' }],
    ['a double click', { textEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }, { type: 'doubleTap' }],
    ['scroll top', { textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } }, { type: 'swipe', dir: 'up' }],
    ['scroll bottom', { sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }, { type: 'swipe', dir: 'down' }],
    ['a long press', { sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } }, { type: 'activity' }],
    ['leaving the app', { sysEvent: { eventType: OsEventTypeList.FOREGROUND_EXIT_EVENT } }, { type: 'activity', foreground: 'exit' }],
    ['coming back to the app', { sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } }, { type: 'activity', foreground: 'enter' }],
    ['system exit', { sysEvent: { eventType: OsEventTypeList.SYSTEM_EXIT_EVENT } }, { type: 'exit' }],
    ['list row 0 without index', { listEvent: {} }, { type: 'select', index: 0 }],
    ['list row 3', { listEvent: { currentSelectItemIndex: 3 } }, { type: 'select', index: 3 }],
    ['a menu item', { menuItemClickEvent: { itemID: 4 } }, { type: 'menu', itemId: 4 }],
  ])('maps %s', (_name, raw, expected) => {
    expect(mapHubEvent(ev(raw))).toEqual(expected)
  })

  it('says where a press came from (sysEvent.eventSource): the R1 ring or a temple, and nothing when it does not say', () => {
    // The simulator sends a click as {"sysEvent":{"eventSource":1}}: the right temple.
    expect(mapHubEvent(ev({ sysEvent: { eventSource: 1 } }))).toEqual({ type: 'tap', source: 'right' })
    expect(mapHubEvent(ev({ sysEvent: { eventSource: 2 } }))).toEqual({ type: 'tap', source: 'ring' })
    expect(mapHubEvent(ev({ sysEvent: { eventSource: 3 } }))).toEqual({ type: 'tap', source: 'left' })
    expect(mapHubEvent(ev({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT, eventSource: 2 } }))).toEqual({ type: 'doubleTap', source: 'ring' })
    expect(mapHubEvent(ev({ sysEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT, eventSource: 2 } }))).toEqual({ type: 'swipe', dir: 'up', source: 'ring' })
    expect(mapHubEvent(ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT, eventSource: 2 } }), { holds: true })).toEqual({ type: 'holdStart', source: 'ring' })
    // The SDK's string form, the dummy 0, an unknown value and no source at all: no field.
    expect(mapHubEvent(ev({ sysEvent: { eventSource: 'TOUCH_EVENT_FROM_RING' } }))).toEqual({ type: 'tap', source: 'ring' })
    for (const eventSource of [0, 9, 'x', undefined]) expect(mapHubEvent(ev({ sysEvent: { eventSource } }))).toEqual({ type: 'tap' })
    expect(mapHubEvent(ev({ textEvent: {} }))).toEqual({ type: 'tap' })
  })

  it('ignores empty envelopes and menu id 0', () => {
    expect(mapHubEvent(ev({}))).toBeNull()
    expect(mapHubEvent(ev({ menuItemClickEvent: { itemID: 0 } }))).toBeNull()
  })
})

describe('admit', () => {
  const tap: Gesture = { type: 'tap' }
  const up: Gesture = { type: 'swipe', dir: 'up' }

  it('drops the duplicate report of one tap', () => {
    const first = admit(initialFilter, tap, 1000)
    expect(first.pass).toBe(true)
    expect(admit(first.filter, tap, 1080).pass).toBe(false)
    expect(admit(first.filter, tap, 1200).pass).toBe(true)
  })

  it('drops scroll repeats of one long swipe but keeps deliberate swipes', () => {
    const first = admit(initialFilter, up, 1000)
    expect(admit(first.filter, up, 1200).pass).toBe(false)
    expect(admit(first.filter, up, 1300).pass).toBe(true)
  })

  it('drops a tap that lands right after the page changed', () => {
    const filter = markScreenChange(initialFilter, 1000)
    expect(admit(filter, tap, 1200).pass).toBe(false)
    expect(admit(filter, tap, 1400).pass).toBe(true)
  })

  it('always lets exit through', () => {
    const first = admit(initialFilter, { type: 'exit' }, 1000)
    expect(admit(first.filter, { type: 'exit' }, 1001).pass).toBe(true)
  })
})

describe('holds (opt-in)', () => {
  const press = ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } })
  const release = ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } })

  it('a long press and its release stay activity unless the app asks for holds', () => {
    expect(mapHubEvent(press)).toEqual({ type: 'activity' })
    expect(mapHubEvent(release)).toEqual({ type: 'activity' })
    expect(mapHubEvent(press, { holds: true })).toEqual({ type: 'holdStart' })
    expect(mapHubEvent(release, { holds: true })).toEqual({ type: 'holdEnd' })
  })

  it('a hold right after a tap is the menu gesture: the hold and its release are dropped', () => {
    const tapped = admit(initialFilter, { type: 'tap' }, 1000)
    const hold = admit(tapped.filter, { type: 'holdStart' }, 1000 + MENU_HOLD_MS - 100)
    expect(hold.pass).toBe(false)
    const end = admit(hold.filter, { type: 'holdEnd' }, 2000)
    expect(end.pass).toBe(false)
    // The next hold, well after any tap, counts, and so does its release.
    const later = admit(end.filter, { type: 'holdStart' }, 5000)
    expect(later.pass).toBe(true)
    expect(admit(later.filter, { type: 'holdEnd' }, 6000).pass).toBe(true)
  })

  it('a hold more than 500 ms after a tap counts', () => {
    const tapped = admit(initialFilter, { type: 'tap' }, 1000)
    expect(admit(tapped.filter, { type: 'holdStart' }, 1000 + MENU_HOLD_MS + 50).pass).toBe(true)
  })
})

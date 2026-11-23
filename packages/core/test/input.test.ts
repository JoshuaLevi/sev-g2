import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { describe, expect, it } from 'vitest'
import { admit, initialFilter, mapHubEvent, markScreenChange, type Gesture } from '../src/glasses/input'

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

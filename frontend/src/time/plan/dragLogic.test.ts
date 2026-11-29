import { describe, expect, it } from 'vitest'
import type { Task } from '../lib/types'
import {
  CLICK_MINUTES, ZOOMS, changed, drawn, edgeScroll, keyStep, keyed, laneAt, minuteAt, movedStart, placeLanes, pressed, resizedEnd, resizedStart,
  saidOf, settle, settleTicks, slotOf, undoable, writeOf, zoomOf, zoomStep, type Slot,
} from './dragLogic'

// 08:00–19:00 drawn, an hour 64 pixels tall.
const range = { start: 480, end: 1140 }
const task = (id: number, start: string | null, minutes = 60): Pick<Task, 'id' | 'start_time' | 'end_time' | 'minutes'> => ({ id, start_time: start, end_time: null, minutes })
const slot = (lane: string, start: number, minutes: number): Slot => ({ lane, start, minutes })

describe('the calendar by hand', () => {
  it('reads a point as a minute of the day, inside the hours drawn', () => {
    expect(minuteAt(0, range, 64)).toBe(480)
    expect(minuteAt(96, range, 64)).toBe(570)
    expect(minuteAt(48, range, 92)).toBeCloseTo(511.3, 1)
    expect(minuteAt(-40, range, 64)).toBe(480)
    expect(minuteAt(99999, range, 64)).toBe(1140)
  })

  it('moves a task by where it is held, to the quarter, keeping it inside the day', () => {
    // Held 20 minutes down a task: the pointer at 10:27 puts its start at 10:00 (10:07, rounded).
    expect(movedStart(627, 20, 60, range)).toBe(600)
    expect(movedStart(634, 20, 60, range)).toBe(615)
    // Never before the first hour, never so late that it ends after the last.
    expect(movedStart(400, 20, 60, range)).toBe(480)
    expect(movedStart(1139, 0, 90, range)).toBe(1050)
    // A task longer than the day drawn starts at its beginning.
    expect(movedStart(700, 0, 900, range)).toBe(480)
  })

  it('makes a task longer or shorter by its lower edge, never under a quarter nor past the day', () => {
    expect(resizedEnd(600, 688, range)).toBe(90)
    expect(resizedEnd(600, 652, range)).toBe(45)
    expect(resizedEnd(600, 500, range)).toBe(15)
    expect(resizedEnd(600, 5000, range)).toBe(540)
    // A task that already ends past the hours drawn keeps at least its quarter.
    expect(resizedEnd(1135, 1200, range)).toBe(15)
  })

  it('moves a task’s start by its upper edge and leaves its end where it is', () => {
    expect(resizedStart(600, 60, 571, range)).toEqual({ start: 570, minutes: 90 })
    expect(resizedStart(600, 60, 640, range)).toEqual({ start: 645, minutes: 15 })
    expect(resizedStart(600, 60, 700, range)).toEqual({ start: 645, minutes: 15 })
    expect(resizedStart(600, 60, 100, range)).toEqual({ start: 480, minutes: 180 })
  })

  it('draws a new task from the quarter pressed to the pointer, downwards or upwards', () => {
    expect(drawn(607, 607, range)).toEqual({ start: 600, minutes: 15 })
    expect(drawn(607, 668, range)).toEqual({ start: 600, minutes: 75 })
    expect(drawn(607, 690, range)).toEqual({ start: 600, minutes: 90 })
    // Upwards: from the pointer's quarter to the end of the quarter pressed.
    expect(drawn(607, 548, range)).toEqual({ start: 540, minutes: 75 })
    expect(drawn(607, 100, range)).toEqual({ start: 480, minutes: 135 })
    expect(drawn(1139, 5000, range)).toEqual({ start: 1125, minutes: 15 })
  })

  it('gives a press without a drag the usual half hour, inside the day', () => {
    expect(pressed(607, range)).toEqual({ start: 600, minutes: CLICK_MINUTES })
    expect(pressed(1139, range)).toEqual({ start: 1110, minutes: 30 })
    expect(pressed(480, range, 15, 60)).toEqual({ start: 480, minutes: 60 })
  })

  it('finds whose lane a point is over, and the nearest one past the edges', () => {
    const lanes = [{ key: 'a', left: 100, right: 300 }, { key: 'b', left: 300, right: 500 }]
    expect(laneAt(150, lanes)).toBe('a')
    expect(laneAt(300, lanes)).toBe('b')
    expect(laneAt(20, lanes)).toBe('a')
    expect(laneAt(900, lanes)).toBe('b')
    expect(laneAt(10, [])).toBeNull()
  })

  it('scrolls the view while a drag is held near an edge, faster the nearer', () => {
    expect(edgeScroll(300, 100, 700)).toBe(0)
    expect(edgeScroll(140, 100, 700)).toBeLessThan(0)
    expect(edgeScroll(690, 100, 700)).toBeGreaterThan(edgeScroll(660, 100, 700))
    expect(edgeScroll(60, 100, 700)).toBe(-18)
    expect(edgeScroll(2000, 100, 700)).toBe(18)
    // A view too short to have a middle does not scroll.
    expect(edgeScroll(110, 100, 160)).toBe(0)
  })

  it('knows where a task is and whether a slot is somewhere else', () => {
    expect(slotOf(task(1, '10:00', 45), 'u3')).toEqual({ lane: 'u3', start: 600, minutes: 45 })
    expect(slotOf(task(1, null), 'u3')).toBeNull()
    expect(changed(slot('a', 600, 60), slot('a', 600, 60))).toBe(false)
    expect(changed(slot('a', 600, 60), slot('b', 600, 60))).toBe(true)
    expect(changed(slot('a', 600, 60), slot('a', 615, 60))).toBe(true)
    expect(changed(slot('a', 600, 60), slot('a', 600, 75))).toBe(true)
    expect(changed(null, slot('a', 600, 60))).toBe(true)
  })

  it('asks the planner to move a task, or to update one whose length changed, and sends the person only when it changed', () => {
    expect(writeOf(slot('a', 600, 60), slot('a', 660, 60))).toEqual({ call: 'move', gives: false })
    expect(writeOf(slot('a', 600, 60), slot('b', 660, 60))).toEqual({ call: 'move', gives: true })
    expect(writeOf(slot('a', 600, 60), slot('a', 600, 90))).toEqual({ call: 'update', gives: false })
    expect(writeOf(slot('a', 600, 60), slot('a', 570, 90))).toEqual({ call: 'update', gives: false })
    // A task from a list beside the calendar is given its hour and its person.
    expect(writeOf(null, slot('a', 600, 60))).toEqual({ call: 'move', gives: true })
  })

  it('says what was done, and offers Undo only for a change that can be put back', () => {
    expect(saidOf(slot('a', 600, 60), slot('a', 660, 60))).toBe('moved_to')
    expect(saidOf(slot('a', 600, 60), slot('b', 660, 60))).toBe('moved_to_person')
    expect(saidOf(slot('a', 600, 60), slot('a', 600, 90))).toBe('resized')
    expect(saidOf(null, slot('a', 600, 60))).toBe('moved_to')
    expect(saidOf(slot('a', 660, 60), slot('a', 600, 60), true)).toBe('put_back')
    expect(undoable(slot('a', 600, 60))).toBe(true)
    expect(undoable(slot('a', 600, 60), true)).toBe(false)
    expect(undoable(null)).toBe(false)
  })

  it('takes Alt with the arrows for the task in focus, and nothing else', () => {
    expect(keyStep({ key: 'ArrowDown', altKey: true, shiftKey: false })).toEqual({ kind: 'move', by: 15 })
    expect(keyStep({ key: 'ArrowUp', altKey: true, shiftKey: false })).toEqual({ kind: 'move', by: -15 })
    expect(keyStep({ key: 'ArrowDown', altKey: true, shiftKey: true })).toEqual({ kind: 'length', by: 15 })
    expect(keyStep({ key: 'ArrowDown', altKey: false, shiftKey: false })).toBeNull()
    expect(keyStep({ key: 'ArrowLeft', altKey: true, shiftKey: false })).toBeNull()
    expect(keyStep({ key: 'ArrowDown', altKey: true, shiftKey: false, ctrlKey: true })).toBeNull()
    expect(keyStep({ key: 'Enter', altKey: true, shiftKey: false })).toBeNull()
  })

  it('steps a slot by a key, and answers nothing at the edge of the day or at the shortest', () => {
    expect(keyed(slot('a', 600, 60), { kind: 'move', by: 15 }, range)).toEqual(slot('a', 615, 60))
    expect(keyed(slot('a', 480, 60), { kind: 'move', by: -15 }, range)).toBeNull()
    expect(keyed(slot('a', 1080, 60), { kind: 'move', by: 15 }, range)).toBeNull()
    expect(keyed(slot('a', 600, 60), { kind: 'length', by: 15 }, range)).toEqual(slot('a', 600, 75))
    expect(keyed(slot('a', 600, 15), { kind: 'length', by: -15 }, range)).toBeNull()
    expect(keyed(slot('a', 1080, 60), { kind: 'length', by: 15 }, range)).toBeNull()
  })

  it('offers three heights of an hour and keeps a choice only if it is one of them', () => {
    expect(ZOOMS).toEqual([44, 64, 92])
    expect(zoomOf('92')).toBe(92)
    expect(zoomOf('70')).toBe(64)
    expect(zoomOf(null)).toBe(64)
    expect(zoomOf(undefined, 44)).toBe(44)
    expect(zoomStep(64, 1)).toBe(92)
    expect(zoomStep(64, -1)).toBe(44)
    expect(zoomStep(92, 1)).toBeNull()
    expect(zoomStep(44, -1)).toBeNull()
    expect(zoomStep(70, 1)).toBe(92)
  })

  it('draws a task where it is going while its write is under way', () => {
    const lanes = [{ key: 'a', tasks: [task(1, '10:00'), task(2, '12:00')] }, { key: 'b', tasks: [task(3, '09:00')] }]
    // Nothing going anywhere: the lanes as they are.
    expect(placeLanes(lanes, new Map())).toEqual(lanes)
    // Task 1 to the other person at 14:00, half an hour longer; a task from a list joins lane a.
    const placed = placeLanes(lanes, new Map([[1, slot('b', 840, 90)], [9, slot('a', 600, 30)]]), [task(9, null, 30)])
    expect(placed[0].tasks.map(t => [t.id, t.start_time, t.end_time, t.minutes])).toEqual([[2, '12:00', null, 60], [9, '10:00', '10:30', 30]])
    expect(placed[1].tasks.map(t => [t.id, t.start_time, t.end_time, t.minutes])).toEqual([[3, '09:00', null, 60], [1, '14:00', '15:30', 90]])
    // A task nobody knows is drawn nowhere, and the lanes given are not changed.
    expect(placeLanes(lanes, new Map([[77, slot('a', 600, 30)]]))[0].tasks).toHaveLength(2)
    expect(lanes[0].tasks).toHaveLength(2)
  })

  it('lets go of an override once the server has the task where it was put', () => {
    const pending = new Map([[1, slot('b', 840, 90)], [2, slot('a', 750, 60)]])
    const before = [{ key: 'a', tasks: [task(1, '10:00'), task(2, '12:00')] }, { key: 'b', tasks: [] }]
    // Not answered yet: the same map (a render that asks changes no state).
    expect(settle(pending, before)).toBe(pending)
    const after = [{ key: 'a', tasks: [task(2, '12:00')] }, { key: 'b', tasks: [task(1, '14:00', 90)] }]
    const left = settle(pending, after)
    expect([...left.keys()]).toEqual([2])
    expect(settle(new Map(), after).size).toBe(0)
  })

  it('shows a tick at once and lets go of it when the server says the same', () => {
    const ticks = new Map([[1, true], [2, false]])
    // Not answered yet: the same map (a render that asks changes no state).
    expect(settleTicks(ticks, [{ id: 1, done: false }, { id: 2, done: true }])).toBe(ticks)
    // Task 1 is done on the server now: its entry goes, the other waits.
    const left = settleTicks(ticks, [{ id: 1, done: true }, { id: 2, done: true }])
    expect([...left]).toEqual([[2, false]])
    // A task that is no longer on the day keeps its entry until its timer takes it.
    expect(settleTicks(new Map([[9, true]]), []).size).toBe(1)
    expect(settleTicks(new Map(), [{ id: 1, done: true }]).size).toBe(0)
  })
})

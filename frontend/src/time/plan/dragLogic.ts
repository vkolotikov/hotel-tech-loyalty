import { toClock, toMinutes } from '../lib/dates'
import type { Task } from '../lib/types'
import type { Range } from './timeline'

/**
 * What a hand does on the day's calendar (owner 2026-11-29: "easier to add, change, move tasks, increase or decrease
 * timing by drag and drop"), as arithmetic: where a block lands when it is moved, how long it gets when an edge is
 * dragged, what a press-and-draw on an empty hour makes, which person a point is over, how the view follows a drag near
 * its edge, what the arrow keys do, and where a task is drawn while its write is under way. Pure: the component only
 * feeds it pointers and draws its answers; the server still decides (the full admin's own `planner/tasks` calls).
 */

/** Everything snaps to a quarter of an hour. */
export const STEP = 15
/** The shortest a task gets by dragging. */
export const MIN_MINUTES = 15
/** A press on an empty hour without a drag draws this much. */
export const CLICK_MINUTES = 30
/** Pixels a pointer travels before a press is a drag (a press that stays put opens the task). */
export const DRAG_SLOP = 4
/** How long a finger rests on a task before it is picked up (a shorter touch scrolls the calendar). */
export const LONG_PRESS_MS = 350

/** Where a task sits: whose lane, when it starts (minutes of the day) and how long it lasts. */
export interface Slot { lane: string; start: number; minutes: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const round = (v: number, step: number) => Math.round(v / step) * step

/** The minute of the day a point `y` pixels down the hours means: exact, kept inside the hours drawn. */
export function minuteAt(y: number, range: Range, hourPx: number): number {
  return clamp(range.start + (y / hourPx) * 60, range.start, range.end)
}

/** A task moved: it keeps its length, and its start follows the pointer less where on the block it was held. */
export function movedStart(pointer: number, grab: number, minutes: number, range: Range, step = STEP): number {
  return clamp(round(pointer - grab, step), range.start, Math.max(range.start, range.end - minutes))
}

/** The lower edge dragged: the new length, never under the shortest and never past the hours drawn. */
export function resizedEnd(start: number, pointer: number, range: Range, step = STEP, min = MIN_MINUTES): number {
  return clamp(round(pointer, step), start + min, Math.max(start + min, range.end)) - start
}

/** The upper edge dragged: the end stays where it is, the start and the length follow. */
export function resizedStart(start: number, minutes: number, pointer: number, range: Range, step = STEP, min = MIN_MINUTES): { start: number; minutes: number } {
  const end = start + minutes
  const next = clamp(round(pointer, step), range.start, end - min)
  return { start: next, minutes: end - next }
}

/**
 * A new task drawn on an empty hour: from the quarter that was pressed down to the pointer, or — dragged upwards —
 * from the pointer down to the end of the quarter that was pressed.
 */
export function drawn(anchor: number, pointer: number, range: Range, step = STEP): { start: number; minutes: number } {
  const from = clamp(Math.floor(anchor / step) * step, range.start, range.end - step)
  if (pointer >= from) {
    const end = clamp(Math.ceil(pointer / step) * step, from + step, range.end)
    return { start: from, minutes: end - from }
  }
  const start = clamp(Math.floor(pointer / step) * step, range.start, from)
  return { start, minutes: from + step - start }
}

/** A press that never became a drag: a slot of the usual length at the quarter pressed, kept inside the hours drawn. */
export function pressed(anchor: number, range: Range, step = STEP, minutes = CLICK_MINUTES): { start: number; minutes: number } {
  const start = clamp(Math.floor(anchor / step) * step, range.start, Math.max(range.start, range.end - minutes))
  return { start, minutes: Math.min(minutes, range.end - start) }
}

/** Whose lane a point is over: the one that holds it, else the nearest (a drag past the last person stays theirs). */
export function laneAt(x: number, lanes: readonly { key: string; left: number; right: number }[]): string | null {
  if (lanes.length === 0) return null
  const inside = lanes.find(l => x >= l.left && x < l.right)
  if (inside) return inside.key
  return [...lanes].sort((a, b) => Math.min(Math.abs(x - a.left), Math.abs(x - a.right)) - Math.min(Math.abs(x - b.left), Math.abs(x - b.right)))[0].key
}

/**
 * How far the view scrolls each frame while a drag is held near one of its edges (pixels; negative is back): nothing in
 * the middle, faster the nearer the edge, at most `max`.
 */
export function edgeScroll(pos: number, start: number, end: number, zone = 48, max = 18): number {
  if (end - start < zone * 2) return 0
  if (pos < start + zone) return -Math.ceil(max * Math.min(1, (start + zone - pos) / zone))
  if (pos > end - zone) return Math.ceil(max * Math.min(1, (pos - (end - zone)) / zone))
  return 0
}

/** Where a task is now, as a slot (null without a time). */
export function slotOf(task: Pick<Task, 'start_time' | 'minutes'>, lane: string): Slot | null {
  const start = toMinutes(task.start_time)
  return start === null ? null : { lane, start, minutes: task.minutes }
}

/** Whether a slot is somewhere else than the task is (a drag let go where it began changes nothing). */
export function changed(from: Slot | null, to: Slot): boolean {
  return !from || from.lane !== to.lane || from.start !== to.start || from.minutes !== to.minutes
}

/* ─── What a change asks of the server, and what is said ─────────── */

/**
 * The call a change by hand makes: a task made longer or shorter is the planner's `update` (its start, end and length
 * together, as the task form writes them); anything else — another time, another person, a task from a list given its
 * hour — is its `move`. `gives` says whether the person is sent too: only when the lane changed, or the task came from
 * a list (so a task that stays with its person is never re-assigned by a drag).
 */
export function writeOf(from: Slot | null, to: Slot): { call: 'move' | 'update'; gives: boolean } {
  return { call: from !== null && from.minutes !== to.minutes ? 'update' : 'move', gives: from === null || from.lane !== to.lane }
}

/** Which sentence says what was done: put back (an Undo), a new length, a new person, or a new time. */
export function saidOf(from: Slot | null, to: Slot, undo = false): 'put_back' | 'resized' | 'moved_to_person' | 'moved_to' {
  if (undo) return 'put_back'
  if (from !== null && from.minutes !== to.minutes) return 'resized'
  return from !== null && from.lane !== to.lane ? 'moved_to_person' : 'moved_to'
}

/** Whether a change can be put back by the same call: one that began somewhere on the calendar, and is not itself an Undo. */
export function undoable(from: Slot | null, undo = false): from is Slot {
  return from !== null && !undo
}

/* ─── The keyboard ───────────────────────────────────────────────── */

export type KeyStep = { kind: 'move' | 'length'; by: number }

/**
 * What a key does to the task in focus: Alt with the up and down arrows moves it a quarter of an hour, and with Shift
 * too makes it shorter or longer. Nothing else is taken (Enter and Space open the task, as a button does).
 */
export function keyStep(e: { key: string; altKey: boolean; shiftKey: boolean; ctrlKey?: boolean; metaKey?: boolean }, step = STEP): KeyStep | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return null
  const by = e.key === 'ArrowUp' ? -step : step
  return { kind: e.shiftKey ? 'length' : 'move', by }
}

/** The slot a key step makes of a slot, or null when it would change nothing (already at the edge, already shortest). */
export function keyed(slot: Slot, step: KeyStep, range: Range, min = MIN_MINUTES): Slot | null {
  const next = step.kind === 'move'
    ? { ...slot, start: clamp(slot.start + step.by, range.start, Math.max(range.start, range.end - slot.minutes)) }
    : { ...slot, minutes: clamp(slot.minutes + step.by, min, Math.max(min, range.end - slot.start)) }
  return changed(slot, next) ? next : null
}

/* ─── How tall an hour is ────────────────────────────────────────── */

/** The heights of an hour a person can choose between, in pixels: compact, usual, roomy. */
export const ZOOMS = [44, 64, 92] as const

/** A kept choice of height as one of the three (anything else is the usual one). */
export function zoomOf(saved: unknown, fallback: number = ZOOMS[1]): number {
  const n = Number(saved)
  return (ZOOMS as readonly number[]).includes(n) ? n : fallback
}

/** One step smaller or larger, or null at the end of the row. */
export function zoomStep(current: number, direction: -1 | 1): number | null {
  const i = (ZOOMS as readonly number[]).indexOf(current)
  const next = ZOOMS[(i < 0 ? 1 : i) + direction]
  return next ?? null
}

/* ─── A task drawn where it is going ─────────────────────────────── */

/** A lane as far as these rules need it. */
export interface LaneOf<T> { key: string; tasks: T[] }

/**
 * The lanes with some tasks drawn elsewhere: a task being dragged, or one just let go whose write the server has not
 * answered yet. Each override names its lane, start and length; the task leaves the lane it was in and is drawn with
 * its new times. A task that is not on the board yet (dropped from a list beside it) joins from `extra`.
 */
export function placeLanes<T extends Pick<Task, 'id' | 'start_time' | 'end_time' | 'minutes'>, L extends LaneOf<T>>(
  lanes: readonly L[], overrides: ReadonlyMap<number, Slot>, extra: readonly T[] = [],
): L[] {
  if (overrides.size === 0) return [...lanes]
  const known = new Map<number, T>()
  for (const task of extra) known.set(task.id, task)
  for (const lane of lanes) for (const task of lane.tasks) known.set(task.id, task)
  return lanes.map(lane => {
    const kept = lane.tasks.filter(task => !overrides.has(task.id))
    const arrived: T[] = []
    for (const [id, slot] of overrides) {
      const task = known.get(id)
      if (!task || slot.lane !== lane.key) continue
      arrived.push({ ...task, start_time: toClock(slot.start), end_time: toClock(slot.start + slot.minutes), minutes: slot.minutes })
    }
    return { ...lane, tasks: [...kept, ...arrived] }
  })
}

/**
 * The overrides still needed once new lanes arrive: one is dropped when the server's task is where it was put. Answers
 * the same map when nothing is dropped (so a render that asks changes no state). An override whose write failed is
 * taken away by its own timer, and the task goes back to where the server has it.
 */
export function settle<T extends Pick<Task, 'id' | 'start_time' | 'minutes'>>(pending: ReadonlyMap<number, Slot>, lanes: readonly LaneOf<T>[]): ReadonlyMap<number, Slot> {
  if (pending.size === 0) return pending
  const where = new Map<number, Slot | null>()
  for (const lane of lanes) for (const task of lane.tasks) where.set(task.id, slotOf(task, lane.key))
  const out = new Map<number, Slot>()
  for (const [id, slot] of pending) if (changed(where.get(id) ?? null, slot)) out.set(id, slot)
  return out.size === pending.size ? pending : out
}

/* ─── A tick shown at once ───────────────────────────────────────── */

/**
 * The ticks still shown ahead of the server (owner 2026-11-29: "easier … option to mark done"): a task pressed done —
 * or not done — is drawn that way at once, and its entry is dropped when the server's task says the same. Answers the
 * same map when nothing is dropped. A tick the server refused is taken away by its own timer.
 */
export function settleTicks(ticks: ReadonlyMap<number, boolean>, tasks: readonly Pick<Task, 'id' | 'done'>[]): ReadonlyMap<number, boolean> {
  if (ticks.size === 0) return ticks
  const server = new Map(tasks.map(task => [task.id, task.done] as const))
  const out = new Map<number, boolean>()
  for (const [id, done] of ticks) if (server.get(id) !== done) out.set(id, done)
  return out.size === ticks.size ? ticks : out
}

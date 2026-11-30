import type { Task } from '../lib/types'
import {
  DRAG_SLOP, LONG_PRESS_MS, changed, drawn, edgeScroll, laneAt, minuteAt, movedStart, pressed, resizedEnd, resizedStart, type Slot,
} from './dragLogic'
import type { Range } from './timeline'

/** What a hand is doing: moving a task, dragging its lower or upper edge, or drawing a new one on an empty hour. */
export type GestureKind = 'move' | 'end' | 'start' | 'draw'

/** A gesture under way, as the calendar draws it: which task (none while drawing) and where it would land. */
export interface Drag { kind: GestureKind; id: number | null; slot: Slot }

/** What the calendar tells its gestures each time it draws: the hours shown, its own box, and what to call. */
export interface GestureEnv {
  range: Range
  hourPx: number
  scroller: HTMLElement | null
  /** Whether work may be put on this person's lane (a drag over a lane it may not stays in its own). */
  mayGive: (lane: string) => boolean
  onDrag: (drag: Drag | null) => void
  /** An empty hour pressed, or drawn on (`drawn`: its length was chosen by hand): the slot a new task would take. */
  onDraw: (slot: Slot, drawn: boolean) => void
  /** A task let go somewhere else than it was. */
  onCommit: (task: Task, from: Slot, to: Slot) => void
}

interface Active {
  kind: GestureKind
  task: Task | null
  from: Slot | null
  lane: string
  /** A move: how far down the block it was held, in minutes. A draw: the minute pressed. */
  anchor: number
  x: number
  y: number
  lastX: number
  lastY: number
  started: boolean
  touch: boolean
  timer: number | null
  frame: number | null
  slot: Slot | null
}

/** The height of the sticky row of names and the width of the column of hours: a drag near them scrolls the view. */
const HEAD = 52
const HOURS = 56

/**
 * The calendar's hand-work, outside React (2026-11-29): one gesture at a time, followed on the window so a task that is
 * drawn in another lane mid-drag never loses it. A mouse or a pen starts at once (past a few pixels, so a press that
 * stays put still opens the task); a finger picks a task up after resting on it, and a shorter touch scrolls. A drag
 * held near an edge scrolls the view. The arithmetic is dragLogic's; this only listens, measures and reports.
 */
export class CalendarGestures {
  private env: GestureEnv | null = null
  private active: Active | null = null
  private endedAt = 0

  set(env: GestureEnv): void { this.env = env }

  /** Whether a drag ended a moment ago: the click that follows it is the drag's own, not a press on the task. */
  justDragged(): boolean { return performance.now() - this.endedAt < 350 }

  /** Whether a finger's gesture has been picked up (the view must not scroll under it). */
  holding(): boolean { return this.active?.started === true }

  press(kind: GestureKind, e: { clientX: number; clientY: number; pointerType: string }, lane: string, task: Task | null, from: Slot | null): void {
    const env = this.env
    if (!env || this.active) return
    const top = this.rects()[0]?.top
    if (top === undefined) return
    const pointer = minuteAt(e.clientY - top, env.range, env.hourPx)
    const touch = e.pointerType === 'touch'
    const g: Active = {
      kind, task, from, lane, anchor: kind === 'move' && from ? pointer - from.start : pointer,
      x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, started: false, touch, timer: null, frame: null, slot: null,
    }
    this.active = g
    window.addEventListener('pointermove', this.onMove)
    window.addEventListener('pointerup', this.onUp)
    window.addEventListener('pointercancel', this.onCancel)
    window.addEventListener('keydown', this.onKey)
    // A finger resting on a task picks it up; an edge's handle (which never scrolls) starts like a mouse does.
    if (touch && kind === 'move') {
      g.timer = window.setTimeout(() => {
        g.timer = null
        if (this.active !== g) return
        try { navigator.vibrate?.(8) } catch { /* no haptics: nothing to feel */ }
        this.start(g)
      }, LONG_PRESS_MS)
    }
  }

  cancel(): void {
    if (!this.active) return
    this.release()
    this.env?.onDrag(null)
  }

  dispose(): void { this.release(); this.env = null }

  private rects(): { key: string; left: number; right: number; top: number }[] {
    const bodies = this.env?.scroller?.querySelectorAll<HTMLElement>('[data-lane-body]') ?? []
    return [...bodies].map(el => { const r = el.getBoundingClientRect(); return { key: el.dataset.laneBody ?? '', left: r.left, right: r.right, top: r.top } })
  }

  private slotAt(g: Active): Slot | null {
    const env = this.env
    const rects = this.rects()
    if (!env || rects.length === 0) return g.slot
    const pointer = minuteAt(g.lastY - rects[0].top, env.range, env.hourPx)
    if (g.kind === 'draw') return { lane: g.lane, ...drawn(g.anchor, pointer, env.range) }
    if (!g.from) return g.slot
    if (g.kind === 'end') return { ...g.from, minutes: resizedEnd(g.from.start, pointer, env.range) }
    if (g.kind === 'start') return { lane: g.from.lane, ...resizedStart(g.from.start, g.from.minutes, pointer, env.range) }
    const over = laneAt(g.lastX, rects) ?? g.lane
    return { lane: env.mayGive(over) ? over : g.from.lane, start: movedStart(pointer, g.anchor, g.from.minutes, env.range), minutes: g.from.minutes }
  }

  private start(g: Active): void {
    g.started = true
    this.update(g)
    const tick = () => {
      if (this.active !== g) return
      const box = this.env?.scroller
      if (box) {
        const r = box.getBoundingClientRect()
        const dy = edgeScroll(g.lastY, r.top + HEAD, r.bottom)
        const dx = g.kind === 'move' ? edgeScroll(g.lastX, r.left + HOURS, r.right) : 0
        if (dy !== 0 || dx !== 0) {
          const before = [box.scrollTop, box.scrollLeft]
          box.scrollTop += dy
          box.scrollLeft += dx
          if (box.scrollTop !== before[0] || box.scrollLeft !== before[1]) this.update(g)
        }
      }
      g.frame = window.requestAnimationFrame(tick)
    }
    g.frame = window.requestAnimationFrame(tick)
  }

  private update(g: Active): void {
    g.slot = this.slotAt(g)
    if (g.slot) this.env?.onDrag({ kind: g.kind, id: g.task?.id ?? null, slot: g.slot })
  }

  private release(): Active | null {
    const g = this.active
    this.active = null
    window.removeEventListener('pointermove', this.onMove)
    window.removeEventListener('pointerup', this.onUp)
    window.removeEventListener('pointercancel', this.onCancel)
    window.removeEventListener('keydown', this.onKey)
    if (g?.timer != null) window.clearTimeout(g.timer)
    if (g?.frame != null) window.cancelAnimationFrame(g.frame)
    return g
  }

  private onMove = (e: PointerEvent): void => {
    const g = this.active
    if (!g) return
    g.lastX = e.clientX
    g.lastY = e.clientY
    if (!g.started) {
      const far = Math.hypot(e.clientX - g.x, e.clientY - g.y)
      // A finger that travels before the task is picked up is scrolling: the gesture is let go.
      if (g.touch && g.kind !== 'end' && g.kind !== 'start') { if (far > DRAG_SLOP * 2) this.cancel(); return }
      if (far < DRAG_SLOP) return
      this.start(g)
      return
    }
    this.update(g)
  }

  private onUp = (): void => {
    const g = this.release()
    const env = this.env
    if (!g || !env) return
    env.onDrag(null)
    if (!g.started) {
      // An empty hour pressed without a drag: a slot of the usual length there. A task pressed: its own click opens it.
      if (g.kind === 'draw') env.onDraw({ lane: g.lane, ...pressed(g.anchor, env.range) }, false)
      return
    }
    this.endedAt = performance.now()
    if (!g.slot) return
    if (g.kind === 'draw') env.onDraw(g.slot, true)
    else if (g.task && g.from && changed(g.from, g.slot)) env.onCommit(g.task, g.from, g.slot)
  }

  private onCancel = (): void => { this.cancel() }

  private onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { this.endedAt = performance.now(); this.cancel() } }
}

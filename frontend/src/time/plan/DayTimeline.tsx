import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Flag, Plus, SlidersHorizontal, Timer, ZoomIn, ZoomOut } from 'lucide-react'
import { toClock, toMinutes } from '../lib/dates'
import { duration, planned } from '../lib/format'
import type { Task } from '../lib/types'
import { TaskGlyph, taskTint, useTaskLook } from '../task/TaskGlyph'
import { Avatar } from '../ui/Avatar'
import { DoneMark } from '../ui/DoneMark'
import { CalendarGestures, type Drag, type GestureKind } from './calendarGestures'
import { ZOOMS, keyStep, keyed, placeLanes, settle, settleTicks, slotOf, zoomOf, zoomStep, type Slot } from './dragLogic'
import { HOUR_PX, columnsOf, heightOf, loadState, minutesAt, topOf, visibleRange } from './timeline'

export interface TimelineLane {
  key: string
  name: string
  works: boolean
  window: { start: string; end: string }
  tasks: Task[]
  load_pct?: number | null
  planned_minutes?: number
  capacity_minutes?: number
}

/** The drag's payload: which task (its id). Lists beside the calendar set the same, so their tasks can be dropped on it. */
export const DRAG = 'application/x-time-task'

const ZOOM_KEY = 'time:calendar-zoom'

function savedZoom(fallback: number): number {
  try { return zoomOf(window.localStorage.getItem(ZOOM_KEY), fallback) } catch { return fallback }
}

/**
 * A day as columns of hours, one per person (one for My day), in its own scrolling view that fills the page's width
 * (owner 2026-11-29: "better design, easier to add, change, move tasks, increase or decrease timing by drag and drop …
 * full width"). The names stay at the top and the hours at the side while it scrolls; it opens at the present hour.
 *
 * By hand: a task is dragged to another time or person (it follows the pointer, its new time written on it), its lower
 * or upper edge is dragged to make it longer or shorter, and an empty hour is pressed — or drawn on, for a length — to
 * add a task there with its title typed in place. A task's tick marks it done. From the keyboard, Alt with the up and
 * down arrows moves the task in focus a quarter of an hour, and with Shift changes its length. A finger picks a task up
 * by resting on it. Tasks from the lists beside the calendar can be dropped on it.
 *
 * Everything it changes it asks for: `onChange` (the page sends it through the full admin's own planner calls and
 * offers Undo), `onQuickAdd`, `onCreate`, `onToggle`. While a write is under way the task is drawn where it was put.
 */
export function DayTimeline({
  lanes, now, onOpen, onCreate, onQuickAdd, onChange, onToggle, mayChange, mayGive, extra = [], hourPx: defaultHourPx = HOUR_PX, viewKey, maxHeight = 'calc(100dvh - 15rem)',
}: {
  lanes: TimelineLane[]
  /** Tasks shown elsewhere on the page (untimed, overdue) that may be dropped here. */
  extra?: Task[]
  now: string | null
  onOpen: (task: Task) => void
  /** The whole form, for a slot (and a title already typed). */
  onCreate?: (lane: string, start: string, minutes?: number, title?: string) => void
  /** A task added at once from the title typed on the calendar. */
  onQuickAdd?: (lane: string, start: string, minutes: number, title: string) => void
  /** A task put somewhere else: another time, person or length. `from` is null for one dropped from a list. */
  onChange?: (task: Task, from: Slot | null, to: Slot) => void
  onToggle?: (task: Task) => void
  /** Whether this person may move and resize the task (default: yes). */
  mayChange?: (task: Task) => boolean
  /** Whether work may be put on this lane (default: yes). */
  mayGive?: (lane: string) => boolean
  hourPx?: number
  /** What the view is of (a day, a person): it scrolls to the present hour when this changes. */
  viewKey?: string
  maxHeight?: string
}) {
  const { t } = useTranslation()
  const lookOf = useTaskLook()
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }
  const [hourPx, setHourPx] = useState(() => savedZoom(defaultHourPx))
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<{ lane: string; minutes: number } | null>(null)
  const [draft, setDraft] = useState<(Slot & { title: string }) | null>(null)
  const [pending, setPending] = useState<ReadonlyMap<number, Slot>>(() => new Map())
  // The task ticked a moment ago: its badge pops and a light runs across its card, once.
  const [fresh, setFresh] = useState<number | null>(null)
  // Ticks shown at once, ahead of the server's answer (a slow answer must not make a press feel ignored).
  const [ticks, setTicks] = useState<ReadonlyMap<number, boolean>>(() => new Map())
  const scroller = useRef<HTMLDivElement>(null)
  const [gestures] = useState(() => new CalendarGestures())

  // A task whose write the server has answered is drawn from the answer again (set during render: nothing to wait for).
  const settled = settle(pending, lanes)
  if (settled !== pending) setPending(settled)

  const all = useMemo(() => lanes.flatMap(l => l.tasks), [lanes])
  // A tick the server has answered is drawn from the answer again.
  const shownTicks = settleTicks(ticks, all)
  if (shownTicks !== ticks) setTicks(shownTicks)
  const isDone = (task: Task) => shownTicks.get(task.id) ?? task.done
  const windowAll = useMemo(() => {
    const starts = lanes.map(l => toMinutes(l.window.start) ?? 540)
    const ends = lanes.map(l => toMinutes(l.window.end) ?? 1080)
    return { start: toClock(Math.min(...starts, 540)), end: toClock(Math.max(...ends, 1020)) }
  }, [lanes])
  const range = useMemo(() => visibleRange(windowAll, all), [windowAll, all])
  const hours = Array.from({ length: (range.end - range.start) / 60 }, (_, i) => range.start + i * 60)
  const height = ((range.end - range.start) / 60) * hourPx
  const nowMin = toMinutes(now)
  // An hour's name that the present time's pill would cover is left out (the pill says the time).
  const underNow = (minute: number) => nowMin !== null && Math.abs(minute - nowMin) * (hourPx / 60) < 14
  const byId = useMemo(() => new Map([...extra, ...all].map(task => [task.id, task])), [all, extra])
  const laneOfTask = useMemo(() => new Map(lanes.flatMap(l => l.tasks.map(task => [task.id, l.key] as const))), [lanes])

  // What is drawn: the server's lanes, with a task whose edge is being dragged, or whose write is under way, where it is going.
  const shown = useMemo(() => {
    const overrides = new Map(settled)
    if (drag && drag.id !== null && (drag.kind === 'end' || drag.kind === 'start')) overrides.set(drag.id, drag.slot)
    return placeLanes(lanes, overrides, extra)
  }, [lanes, settled, drag, extra])

  const commit = (task: Task, from: Slot | null, to: Slot) => {
    if (!onChange) return
    setPending(before => new Map(before).set(task.id, to))
    // A write that fails or is refused leaves no answer to settle on: the task goes back after a while.
    window.setTimeout(() => setPending(before => {
      if (before.get(task.id) !== to) return before
      const next = new Map(before)
      next.delete(task.id)
      return next
    }), 8000)
    onChange(task, from, to)
  }

  useEffect(() => {
    gestures.set({
      range, hourPx, scroller: scroller.current,
      mayGive: lane => mayGive?.(lane) ?? true,
      onDrag: next => setDrag(next),
      onDraw: slot => setDraft({ ...slot, title: '' }),
      onCommit: commit,
    })
  })
  useEffect(() => () => gestures.dispose(), [gestures])

  // A finger holding a task must not scroll the view under it (the listener has to be able to say no).
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const hold = (e: TouchEvent) => { if (gestures.holding()) e.preventDefault() }
    el.addEventListener('touchmove', hold, { passive: false })
    return () => el.removeEventListener('touchmove', hold)
  }, [gestures])

  // It opens an hour before now (today), else at the start of the working day.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const focus = nowMin !== null && nowMin >= range.start && nowMin <= range.end ? nowMin - 60 : (toMinutes(windowAll.start) ?? range.start) - 30
    el.scrollTop = Math.max(0, topOf(focus, range, hourPx))
    // Only when the view is of something else: a task moved or a minute passed must not scroll it away from the hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey])

  const tick = (task: Task) => {
    if (!onToggle) return
    const next = !isDone(task)
    setTicks(before => new Map(before).set(task.id, next))
    // A press the server refuses leaves no answer to settle on: the task goes back after a while.
    window.setTimeout(() => setTicks(before => {
      if (!before.has(task.id)) return before
      const after = new Map(before)
      after.delete(task.id)
      return after
    }), 8000)
    setFresh(next ? task.id : null)
    if (next) window.setTimeout(() => setFresh(now => (now === task.id ? null : now)), 1600)
    onToggle(task)
  }

  const zoom = (direction: -1 | 1) => {
    const next = zoomStep(hourPx, direction)
    if (next === null) return
    setHourPx(next)
    try { window.localStorage.setItem(ZOOM_KEY, String(next)) } catch { /* not kept: the usual height next time */ }
  }

  const press = (kind: GestureKind, e: PointerEvent, lane: string, task: Task | null) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    gestures.press(kind, e, lane, task, task ? slotOf(task, lane) : null)
  }

  const onKey = (e: KeyboardEvent, task: Task, lane: string) => {
    const step = keyStep(e)
    const from = slotOf(task, lane)
    if (!step || !from || !onChange || !(mayChange?.(task) ?? true)) return
    e.preventDefault()
    const to = keyed(from, step, range)
    if (to) commit(task, from, to)
  }

  const dropAt = (e: DragEvent<HTMLDivElement>, lane: string) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return { lane, minutes: minutesAt(e.clientY - rect.top, range, 15, hourPx) }
  }

  const submitDraft = () => {
    if (!draft) return
    const title = draft.title.trim()
    if (!title) return
    if (onQuickAdd) onQuickAdd(draft.lane, toClock(draft.start), draft.minutes, title)
    else onCreate?.(draft.lane, toClock(draft.start), draft.minutes, title)
    setDraft(null)
  }

  const canAdd = Boolean(onCreate || onQuickAdd)
  const single = lanes.length === 1
  const hint = t('time.plan.keys_hint', 'Alt with the up and down arrows moves the task a quarter of an hour; with Shift it changes its length.')
  const range2 = (slot: { start: number; minutes: number }) => `${toClock(slot.start)}–${toClock(slot.start + slot.minutes)}`

  return (
    <div ref={scroller} data-calendar="" data-dragging={drag ? drag.kind : undefined}
      className={`time-scroll time-cal relative overflow-auto rounded-2xl border border-a-border bg-a-surface shadow-a-sm ${drag ? 'select-none' : ''}`}
      style={{ maxHeight, '--time-hour-px': `${hourPx}px` } as CSSProperties}>
      <p id="time-cal-keys" className="sr-only">{hint}</p>
      <div className="flex w-max min-w-full">
        {/* The hours, and over them how tall an hour is drawn. */}
        <div className="sticky left-0 z-30 w-14 shrink-0 border-r border-a-border bg-a-surface">
          <div className="sticky top-0 z-10 flex h-[52px] items-center justify-center gap-0.5 border-b border-a-border bg-a-surface">
            <button type="button" onClick={() => zoom(-1)} disabled={hourPx <= ZOOMS[0]} data-zoom="out"
              aria-label={t('time.plan.zoom_out', 'Smaller hours')} title={t('time.plan.zoom_out', 'Smaller hours')}
              className="grid h-6 w-6 place-items-center rounded-md text-a-text-2 hover:bg-a-surface-2 hover:text-a-text disabled:opacity-30"><ZoomOut size={13} aria-hidden /></button>
            <button type="button" onClick={() => zoom(1)} disabled={hourPx >= ZOOMS[ZOOMS.length - 1]} data-zoom="in"
              aria-label={t('time.plan.zoom_in', 'Taller hours')} title={t('time.plan.zoom_in', 'Taller hours')}
              className="grid h-6 w-6 place-items-center rounded-md text-a-text-2 hover:bg-a-surface-2 hover:text-a-text disabled:opacity-30"><ZoomIn size={13} aria-hidden /></button>
          </div>
          <div className="relative" style={{ height }}>
            {hours.map(h => (
              <span key={h} className="absolute right-2 -translate-y-1/2 font-a-mono text-xs text-a-text" style={{ top: topOf(h, range, hourPx) }}>
                {h > range.start && !underNow(h) ? toClock(h) : ''}
              </span>
            ))}
            {/* The half hours, fainter, where an hour is tall enough for both. */}
            {hourPx >= ZOOMS[1] && hours.map(h => (
              <span key={`${h}h`} aria-hidden data-half="" className="absolute right-2 -translate-y-1/2 font-a-mono text-xs text-a-text-2 opacity-70" style={{ top: topOf(h + 30, range, hourPx) }}>
                {underNow(h + 30) ? '' : toClock(h + 30)}
              </span>
            ))}
            {nowMin !== null && nowMin >= range.start && nowMin <= range.end && (
              <span aria-hidden data-now={toClock(nowMin)} className="time-now-pill absolute right-1 z-10 -translate-y-1/2 rounded-md px-1 font-a-mono text-xs font-semibold leading-5" style={{ top: topOf(nowMin, range, hourPx) }}>
                {toClock(nowMin)}
              </span>
            )}
          </div>
        </div>

        {shown.map(lane => {
          const placed = columnsOf(lane.tasks)
          const ws = toMinutes(lane.window.start) ?? range.start
          const we = toMinutes(lane.window.end) ?? range.end
          const state = loadState(lane.load_pct)
          const giveable = mayGive?.(lane.key) ?? true
          const moving = drag?.kind === 'move' && drag.slot.lane === lane.key ? drag : null
          const drawing = drag?.kind === 'draw' && drag.slot.lane === lane.key ? drag.slot : null
          const typed = draft && draft.lane === lane.key ? draft : null
          return (
            <div key={lane.key} data-lane={lane.key} className={`border-r border-a-border last:border-r-0 ${single ? 'min-w-0 flex-1' : 'min-w-40 flex-1 basis-40'}`}>
              <div className="sticky top-0 z-20 flex h-[52px] items-center gap-2.5 border-b border-a-border bg-a-surface px-3" data-lane-head="">
                {!single && <Avatar name={lane.name} size="sm" />}
                <div className="min-w-0 flex-1" title={lane.name}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 truncate text-sm font-semibold leading-5 text-a-text">{lane.name}</span>
                    {!lane.works && <span className="shrink-0 rounded-full bg-a-surface-2 px-1.5 text-xs leading-5 text-a-text-2">{t('time.plan.off', 'Off')}</span>}
                  </span>
                  {/* The day's load under the name: a short bar and its figure. */}
                  {lane.works && lane.load_pct !== undefined && lane.load_pct !== null && (
                    <span className="mt-0.5 flex items-center gap-1.5" title={t('time.plan.load_of', '{{planned}} of {{capacity}}', { planned: planned(lane.planned_minutes ?? 0, units), capacity: duration(lane.capacity_minutes ?? 0, units) })}>
                      <span aria-hidden data-lane-load={state} className="block h-1 min-w-0 max-w-24 flex-1 overflow-hidden rounded-full bg-a-surface-2">
                        <span className={`block h-full rounded-full time-load-${state === 'none' ? 'ok' : state}`} style={{ width: `${Math.min(100, lane.load_pct)}%` }} />
                      </span>
                      <span className="shrink-0 font-a-mono text-xs leading-none text-a-text-2">{lane.load_pct}%</span>
                    </span>
                  )}
                </div>
              </div>

              <div role="presentation" data-lane-body={lane.key}
                className={`time-hours relative ${canAdd && giveable ? 'time-cal-add' : ''} ${drop?.lane === lane.key || moving ? 'time-cal-over' : ''}`} style={{ height }}
                onPointerDown={e => { if (canAdd && giveable && e.target === e.currentTarget) { setDraft(null); press('draw', e, lane.key, null) } }}
                onDragOver={e => { if (!onChange || !giveable) return; e.preventDefault(); setDrop(dropAt(e, lane.key)) }}
                onDragLeave={() => setDrop(null)}
                onDrop={e => {
                  if (!onChange || !giveable) return
                  e.preventDefault()
                  const task = byId.get(Number(e.dataTransfer.getData(DRAG)))
                  const at = dropAt(e, lane.key)
                  setDrop(null)
                  // One already on the calendar is moved (and can be put back); one from a list beside it is given its time.
                  const home = task ? laneOfTask.get(task.id) : undefined
                  if (task) commit(task, home !== undefined ? slotOf(task, home) : null, { lane: at.lane, start: at.minutes, minutes: task.minutes })
                }}>
                {/* The hours outside this person's day. */}
                {ws > range.start && <div aria-hidden className="time-off-hours pointer-events-none absolute inset-x-0 top-0" style={{ height: topOf(ws, range, hourPx) }} />}
                {we < range.end && <div aria-hidden className="time-off-hours pointer-events-none absolute inset-x-0" style={{ top: topOf(we, range, hourPx), bottom: 0 }} />}
                {!lane.works && <div aria-hidden className="time-off-hours pointer-events-none absolute inset-0" />}

                {/* Where a task from a list beside the calendar would land. */}
                {drop?.lane === lane.key && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-1 z-20 flex h-5 items-center rounded-md bg-a-accent px-1.5 font-a-mono text-xs font-semibold text-a-accent-ink" style={{ top: topOf(drop.minutes, range, hourPx) }}>
                    {toClock(drop.minutes)}
                  </div>
                )}

                {placed.map(({ item: task, column, columns, start }) => {
                  const look = lookOf(task)
                  const h = heightOf(task.minutes, hourPx)
                  const changeable = Boolean(onChange) && (mayChange?.(task) ?? true)
                  const lifted = drag?.kind === 'move' && drag.id === task.id
                  const sizing = drag !== null && drag.id === task.id && drag.kind !== 'move'
                  const done = isDone(task)
                  const flag = done ? null : task.priority_rank === 0 ? 'high' : task.priority_rank === 2 ? 'low' : null
                  // A card of 40 minutes or more at the usual height, with the lane to itself: room for a larger icon and
                  // a larger tick. Tasks that overlap share the lane's width and keep the small ones, so a title still fits.
                  const roomy = h >= 40 && columns === 1
                  return (
                    <div key={task.id} data-task={task.id} data-start={task.start_time ?? undefined} data-minutes={task.minutes}
                      data-done={done ? '' : undefined} data-lifted={sizing ? '' : undefined}
                      title={task.task_group ? `${task.title} · ${task.task_group}` : task.title}
                      onPointerDown={e => { if (changeable && !(e.target as HTMLElement).closest('[data-handle],[data-tick]')) press('move', e, lane.key, task) }}
                      onContextMenu={e => { if (gestures.holding()) e.preventDefault() }}
                      className={`time-task group/block absolute z-10 transition-[background-color,box-shadow,opacity] hover:z-[15] ${changeable ? 'cursor-grab' : ''} ${lifted ? 'opacity-35' : ''} ${sizing ? 'z-[16] shadow-a' : ''}`}
                      style={{
                        ...taskTint(look.color),
                        top: topOf(start, range, hourPx) + 1,
                        height: h,
                        left: `calc(${(column / columns) * 100}% + 2px)`,
                        width: `calc(${100 / columns}% - 4px)`,
                      }}>
                      {done && fresh === task.id && <span aria-hidden data-fresh="" className="time-done-sweep" />}
                      <button type="button" onClick={() => { if (!gestures.justDragged()) onOpen(task) }} onKeyDown={e => onKey(e, task, lane.key)}
                        aria-label={`${task.start_time}–${task.end_time} ${task.title}`} aria-describedby={changeable ? 'time-cal-keys' : undefined}
                        aria-keyshortcuts={changeable ? 'Alt+ArrowUp Alt+ArrowDown Alt+Shift+ArrowUp Alt+Shift+ArrowDown' : undefined}
                        className={`absolute inset-0 flex items-start gap-1.5 overflow-hidden rounded-[inherit] pl-1.5 text-left focus-visible:outline-2 focus-visible:outline-a-accent ${roomy ? 'py-1.5' : 'py-[3px]'} ${onToggle ? (roomy ? 'pr-8' : 'pr-6') : 'pr-1.5'} ${changeable ? 'cursor-grab' : ''}`}>
                        {/* The task's icon: larger where the card has the room for it. */}
                        <span aria-hidden className={`grid shrink-0 place-items-center ${roomy ? 'h-8 w-5' : 'h-4 w-4'}`}>
                          {task.running ? <Timer size={roomy ? 18 : 14} data-task-icon="clock" className="animate-pulse" /> : <TaskGlyph icon={look.icon} size={roomy ? 18 : 14} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex w-full min-w-0 items-center gap-1">
                            <span className="time-task-title truncate text-xs font-semibold leading-4">{task.title}</span>
                            {flag && <Flag size={11} aria-hidden data-flag={flag} className={`shrink-0 ${flag === 'high' ? 'text-a-danger' : 'text-a-st-confirmed'}`} />}
                          </span>
                          {h >= 36 && (
                            <span className="block w-full truncate text-xs leading-4 tabular-nums text-a-text-2">
                              {sizing ? `${range2({ start, minutes: task.minutes })} · ${duration(task.minutes, units)}` : `${task.start_time}–${task.end_time}`}
                            </span>
                          )}
                        </span>
                      </button>
                      {onToggle && (
                        <button type="button" data-tick="" disabled={!(mayChange?.(task) ?? true)} onClick={() => tick(task)}
                          aria-pressed={done}
                          aria-label={`${done ? t('time.task.undo_done', 'Mark not done') : t('time.task.mark_done', 'Mark done')}: ${task.title}`}
                          title={done ? t('time.task.undo_done', 'Mark not done') : t('time.task.mark_done', 'Mark done')}
                          className={`time-tick absolute grid place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-a-accent ${roomy ? 'right-1 top-1 h-7 w-7' : 'right-0.5 top-0 h-[22px] w-[22px]'}`}>
                          <DoneMark done={done} small={!roomy} fresh={fresh === task.id} />
                        </button>
                      )}
                      {changeable && (
                        <>
                          <span aria-hidden data-handle="start" title={t('time.plan.drag_start', 'Drag to change when it starts')} onPointerDown={e => press('start', e, lane.key, task)}
                            className="time-cal-handle absolute inset-x-2 -top-1 h-2.5 cursor-ns-resize touch-none" />
                          <span aria-hidden data-handle="end" title={t('time.plan.drag_end', 'Drag to make it longer or shorter')} onPointerDown={e => press('end', e, lane.key, task)}
                            className="time-cal-handle time-cal-handle-end absolute inset-x-2 -bottom-1 h-2.5 cursor-ns-resize touch-none" />
                        </>
                      )}
                    </div>
                  )
                })}

                {/* The task in the hand: where it would land, with its new time. */}
                {moving && moving.id !== null && (() => {
                  const task = byId.get(moving.id)
                  if (!task) return null
                  const look = lookOf(task)
                  return (
                    <div aria-hidden data-ghost={toClock(moving.slot.start)} data-lifted=""
                      className="time-task time-cal-ghost pointer-events-none absolute inset-x-0.5 z-40 overflow-hidden py-[3px] pl-1.5 pr-1.5"
                      style={{ ...taskTint(look.color), top: topOf(moving.slot.start, range, hourPx) + 1, height: heightOf(moving.slot.minutes, hourPx) }}>
                      <span className="flex w-full min-w-0 items-center gap-1">
                        <TaskGlyph icon={look.icon} size={14} />
                        <span className="truncate text-xs font-semibold leading-4">{task.title}</span>
                      </span>
                      <span className="block truncate pl-[18px] text-xs font-semibold leading-4 tabular-nums text-a-accent-text">{range2(moving.slot)}</span>
                    </div>
                  )
                })()}

                {/* A new task being drawn on an empty hour. */}
                {drawing && (
                  <div aria-hidden data-drawing={toClock(drawing.start)} className="time-cal-new pointer-events-none absolute inset-x-1 z-30 rounded-xl px-2 py-1"
                    style={{ top: topOf(drawing.start, range, hourPx) + 1, height: heightOf(drawing.minutes, hourPx) }}>
                    <span className="block truncate font-a-mono text-xs font-semibold leading-4 text-a-accent-text">{range2(drawing)} · {duration(drawing.minutes, units)}</span>
                  </div>
                )}

                {/* The slot just pressed or drawn: its title is typed in place. */}
                {typed && (
                  <form data-draft={toClock(typed.start)} data-draft-minutes={typed.minutes} onSubmit={e => { e.preventDefault(); submitDraft() }}
                    className="time-cal-new absolute inset-x-1 z-30 rounded-xl"
                    style={{ top: topOf(typed.start, range, hourPx) + 1, minHeight: Math.max(34, heightOf(typed.minutes, hourPx)) }}>
                    <div className="flex h-8 items-center gap-1 rounded-xl border border-a-accent bg-a-surface pl-2 pr-1 shadow-a">
                      <input autoFocus value={typed.title} maxLength={200} onChange={e => setDraft({ ...typed, title: e.target.value })}
                        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) } }}
                        onBlur={e => { if (!typed.title.trim() && !e.currentTarget.form?.contains(e.relatedTarget as Node | null)) setDraft(null) }}
                        aria-label={t('time.plan.quick_title', 'Title of the new task, {{time}}', { time: range2(typed) })}
                        placeholder={`${range2(typed)} · ${t('time.plan.quick_placeholder', 'New task…')}`}
                        className="min-w-0 flex-1 bg-transparent text-sm text-a-text placeholder:text-a-text-2 focus:outline-hidden" />
                      {onCreate && (
                        <button type="button" data-draft-more="" onClick={() => { onCreate(typed.lane, toClock(typed.start), typed.minutes, typed.title.trim() || undefined); setDraft(null) }}
                          aria-label={t('time.plan.quick_more', 'More options')} title={t('time.plan.quick_more', 'More options')}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-a-text-2 hover:bg-a-surface-2 hover:text-a-text"><SlidersHorizontal size={13} aria-hidden /></button>
                      )}
                      <button type="submit" disabled={!typed.title.trim()} aria-label={t('time.plan.quick_add', 'Add the task')} title={t('time.plan.quick_add', 'Add the task')}
                        className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-a-accent text-a-accent-ink disabled:opacity-40"><Check size={14} aria-hidden /></button>
                    </div>
                  </form>
                )}

                {/* An empty calendar says how to fill it, once. */}
                {canAdd && giveable && single && placed.length === 0 && !typed && !drawing && (
                  <p aria-hidden className="pointer-events-none absolute inset-x-0 flex items-center justify-center gap-1.5 text-sm text-a-text-2" style={{ top: topOf((toMinutes(lane.window.start) ?? range.start) + 90, range, hourPx) }}>
                    <Plus size={15} />{t('time.plan.empty_hint', 'Press an hour to add a task, or draw its length')}
                  </p>
                )}

                {nowMin !== null && nowMin >= range.start && nowMin <= range.end && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 z-[18]" style={{ top: topOf(nowMin, range, hourPx) }}>
                    <div className="time-now h-0.5 w-full" />
                    <div className="time-now absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full" />
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

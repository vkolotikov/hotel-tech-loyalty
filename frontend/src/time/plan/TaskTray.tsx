import type { DragEvent, ReactNode } from 'react'
import { Flag, type LucideIcon } from 'lucide-react'
import type { Task } from '../lib/types'
import { TaskGlyph, taskTint, useTaskLook } from '../task/TaskGlyph'
import { DoneMark } from '../ui/DoneMark'
import { InfoTip } from '../ui/InfoTip'
import { DRAG } from './DayTimeline'

/** A task waiting in a tray: what its chip says beside the title (a person, a day). */
export interface TrayItem { task: Task; note?: string }

/**
 * Tasks waiting over the day's calendar as a row of chips (2026-11-29): the day's tasks without a time, or the open
 * ones of earlier days. Each is dragged onto an hour to give it its time (the calendar takes the drop) or pressed to
 * open it. Nothing is drawn when nothing waits.
 */
export function TaskTray({ kind, title, line, icon: Icon, tone = 'neutral', items, onOpen, action, itemAction }: {
  kind: string
  title: string
  /** How the tray is used: an (i), not a sentence. */
  line: string
  icon: LucideIcon
  tone?: 'neutral' | 'danger'
  items: TrayItem[]
  onOpen: (task: Task) => void
  action?: ReactNode
  /** A small action of each chip's own (bring it into today, say). */
  itemAction?: (task: Task) => ReactNode
}) {
  const lookOf = useTaskLook()
  if (items.length === 0) return null
  return (
    <section data-tray={kind} data-tray-count={items.length} aria-label={title}
      className={`flex min-w-0 flex-1 basis-80 items-start gap-3 rounded-2xl border border-dashed bg-a-surface px-3 py-2 shadow-a-sm ${tone === 'danger' ? 'border-a-danger/45' : 'border-a-border'}`}>
      <div className="flex min-h-8 shrink-0 items-center gap-1.5">
        <Icon size={16} aria-hidden className={tone === 'danger' ? 'text-a-danger' : 'text-a-text-2'} />
        <h2 className="hidden text-sm font-semibold text-a-text sm:block">{title}</h2>
        <span className={`rounded-full px-1.5 text-xs font-semibold leading-5 ${tone === 'danger' ? 'bg-a-danger/12 text-a-danger' : 'bg-a-surface-2 text-a-text'}`}>{items.length}</span>
        <InfoTip text={line} />
      </div>
      <ul className="time-scroll flex max-h-[3.875rem] min-w-0 flex-1 flex-wrap gap-1.5 overflow-y-auto">
        {items.map(({ task, note }) => {
          const look = lookOf(task)
          return (
            <li key={task.id} draggable data-tray-task={task.id} data-done={task.done ? '' : undefined}
              onDragStart={(e: DragEvent<HTMLLIElement>) => { e.dataTransfer.setData(DRAG, String(task.id)); e.dataTransfer.effectAllowed = 'move' }}
              className="time-task flex h-7 max-w-full cursor-grab items-center" style={taskTint(look.color)}>
              <button type="button" onClick={() => onOpen(task)} title={note ? `${task.title} · ${note}` : task.title}
                className="flex h-full min-w-0 max-w-64 cursor-grab items-center gap-1.5 rounded-[inherit] px-1.5 text-left text-xs focus-visible:outline-2 focus-visible:outline-a-accent">
                <TaskGlyph icon={look.icon} size={14} />
                <span className="time-task-title truncate font-semibold">{task.title}</span>
                {!task.done && task.priority_rank === 0 && <Flag size={11} aria-hidden data-flag="high" className="shrink-0 text-a-danger" />}
                {note && <span className="hidden shrink-0 text-a-text-2 sm:inline">{note}</span>}
                {task.done && <DoneMark done small />}
              </button>
              {itemAction?.(task)}
            </li>
          )
        })}
      </ul>
      {action}
    </section>
  )
}

import { createElement, type CSSProperties } from 'react'
import { getIcon } from '../../lib/plannerMeta'
import { useBoot } from '../TimeProvider'
import { taskLookOf } from '../settings/settingsLogic'
import type { Task } from '../lib/types'

/** What a task looks like wherever it is drawn: its type's colour and its own icon (settingsLogic's `taskLookOf`). */
// eslint-disable-next-line react-refresh/only-export-components
export function useTaskLook(): (task: Pick<Task, 'task_group' | 'task_category'>) => { icon: string; color: string } {
  const { groups, channels } = useBoot().settings
  return task => taskLookOf(task, groups, channels)
}

/**
 * The colour a task's block is drawn from, handed to time.css as `--time-task`: the `time-task` and `time-task-chip`
 * classes make the wash, the text and the edge of it, for the light and the dark page alike.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function taskTint(color: string): CSSProperties {
  return { '--time-task': color } as CSSProperties
}

/** A task's icon by its key: the full admin's own list (lib/plannerMeta), drawn in the colour of the text around it. */
export function TaskGlyph({ icon, size = 12, className = '' }: { icon: string; size?: number; className?: string }) {
  // createElement: the icon is looked up, not declared (react-hooks/static-components).
  return createElement(getIcon(icon), { size, 'aria-hidden': true, 'data-task-icon': icon, className: `shrink-0 ${className}` })
}

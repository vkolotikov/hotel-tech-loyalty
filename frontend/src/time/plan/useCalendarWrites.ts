import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toClock } from '../lib/dates'
import { errorText } from '../lib/errors'
import { duration } from '../lib/format'
import { useRefresh } from '../lib/queries'
import { assignmentOf, plannerApi, type PersonRef } from '../lib/tasks'
import type { Task } from '../lib/types'
import { useToast } from '../ui/Toast'
import { saidOf, undoable, writeOf, type Slot } from './dragLogic'

/**
 * What the day's calendar writes when a hand changes it (2026-11-29), for the Planner and My day alike — through the
 * full admin's own planner calls, never a rule of its own: a task put at another time or with another person is the
 * planner's `move`; a task made longer or shorter is its `update` (the start, the end and the length together, as the
 * task form writes them); a title typed on an hour is its `create`. What was done is said with a way back (Undo puts
 * the task where it was, by the same call); a change the server refuses is read again, so the task returns.
 */
export function useCalendarWrites({ date, personOf, mayPut }: {
  date: string
  /** Who a lane is: the person to give the task to, or null for nobody's lane. */
  personOf: (lane: string) => PersonRef | null
  /** Whether this person may put the task on that lane (the planning mode): a refusal is said, not sent. */
  mayPut?: (task: Task, lane: string) => boolean
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const refresh = useRefresh()
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }

  const write = useMutation({
    mutationFn: async ({ task, from, to }: { task: Task; from: Slot | null; to: Slot; undo?: boolean }): Promise<unknown> => {
      const { call, gives } = writeOf(from, to)
      const who = gives ? assignmentOf(personOf(to.lane)) : {}
      const start = toClock(to.start)
      return call === 'update'
        ? plannerApi.update(task.id, { start_time: start, end_time: toClock(to.start + to.minutes), duration_minutes: to.minutes, ...who })
        : plannerApi.move(task.id, { task_date: date, start_time: start, ...who })
    },
    onSuccess: (_, { task, from, to, undo }) => {
      refresh()
      toast(said(from, to, undo), 'success', undoable(from, undo) ? { label: t('time.common.undo', 'Undo'), run: () => write.mutate({ task, from: to, to: from, undo: true }) } : undefined)
    },
    onError: error => { refresh(); toast(errorText(t, error), 'danger') },
  })

  const said = (from: Slot | null, to: Slot, undo?: boolean): string => {
    const time = toClock(to.start)
    switch (saidOf(from, to, undo)) {
      case 'put_back': return t('time.plan.put_back', 'Put back')
      case 'resized': return t('time.plan.resized', 'Now {{length}}: {{time}}', { length: duration(to.minutes, units), time: `${time}–${toClock(to.start + to.minutes)}` })
      case 'moved_to_person': {
        const name = personOf(to.lane)?.name
        return name ? t('time.plan.moved_to_person', 'Moved to {{name}}, {{time}}', { name, time }) : t('time.plan.moved_to', 'Moved to {{time}}', { time })
      }
      default: return t('time.plan.moved_to', 'Moved to {{time}}', { time })
    }
  }

  const add = useMutation({
    mutationFn: ({ lane, start, minutes, title }: { lane: string; start: string; minutes: number; title: string }) =>
      plannerApi.create({ title, task_date: date, start_time: start, duration_minutes: minutes, priority: 'Normal', ...assignmentOf(personOf(lane)) }),
    onSuccess: () => { refresh(); toast(t('time.task.created', 'Task added')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })

  return {
    /** A task put somewhere else by hand (`from` is null for one dropped from a list beside the calendar). */
    change: (task: Task, from: Slot | null, to: Slot) => {
      if (mayPut && !mayPut(task, to.lane)) {
        refresh()
        toast(t('time.errors.own_day_only', 'In this planner everyone plans only their own day. A manager can plan a colleague’s work.'), 'danger')
        return
      }
      write.mutate({ task, from, to })
    },
    /** A task added from the title typed on an hour. */
    quickAdd: (lane: string, start: string, minutes: number, title: string) => add.mutate({ lane, start, minutes, title }),
  }
}

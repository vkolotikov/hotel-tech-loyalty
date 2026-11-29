import { useTranslation } from 'react-i18next'
import { Flag } from 'lucide-react'
import { useBoot } from '../TimeProvider'
import { lookOf } from '../settings/settingsLogic'
import { TaskGlyph, taskTint } from '../task/TaskGlyph'

/**
 * What the calendar's marks mean (the owner's design, 2026-11-29): each type of the planner's settings with its icon in
 * its colour, and the two priorities a task wears a flag for (a normal one wears none). Nothing here is pressed.
 */
export function Legend() {
  const { t } = useTranslation()
  const groups = useBoot().settings.groups
  return (
    <div data-legend="" aria-label={t('time.plan.legend', 'What the marks mean')} role="group"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-a-border bg-a-surface px-3.5 py-2 text-xs text-a-text-2">
      {groups.length > 0 && (
        <>
          <span className="font-semibold text-a-text">{t('time.plan.legend_types', 'Task type')}</span>
          {groups.map(g => {
            const look = lookOf(g.name, groups)
            return (
              <span key={g.name} className="time-task-chip inline-flex items-center gap-1.5 bg-transparent!" style={taskTint(look.color)}>
                <TaskGlyph icon={look.icon} size={13} />{g.name}
              </span>
            )
          })}
          <span aria-hidden className="h-4 w-px bg-a-border" />
        </>
      )}
      <span className="font-semibold text-a-text">{t('time.plan.legend_priority', 'Priority')}</span>
      <span className="inline-flex items-center gap-1.5"><Flag size={12} aria-hidden className="text-a-danger" />{t('time.priority.high', 'High')}</span>
      <span className="inline-flex items-center gap-1.5"><Flag size={12} aria-hidden className="text-a-st-confirmed" />{t('time.priority.low', 'Low')}</span>
    </div>
  )
}

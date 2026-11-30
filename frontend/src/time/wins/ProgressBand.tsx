import { useTranslation } from 'react-i18next'
import { CalendarCheck, ChevronRight, Star, Trophy } from 'lucide-react'
import { useRecognition } from '../lib/queries'
import type { Recognition } from '../lib/types'
import { IconButton } from '../ui/IconButton'
import { GoalRing, LevelChip, StreakChip, WeekDots } from './parts'
import { levelOf, nextStep } from './winsLogic'

/**
 * My day's band of progress (2026-11-28, the owner: "so they are interested to fill and do tasks"): the daily goal as
 * a ring (the person's character inside it, in the mood of the day and in what it wears), what earns the next points,
 * today's and the week's points, the streak, the level, how full the calendar is, the week day by day and the way to
 * Achievements. Every figure is the server's (time/recognition); nothing shows when the
 * organisation switched recognition off or the person is not on the team list. Since 2026-11-29 ("minimize copy, more
 * icons") each figure is its icon and the number; the sentence it stood in is its tooltip and what is read out.
 */
export function ProgressBand() {
  const { data } = useRecognition()
  return data?.me ? <ProgressBandView data={data} /> : null
}

export function ProgressBandView({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const me = data.me
  if (!me) return null
  const today = me.today
  const step = nextStep(today)
  const share = data.rules?.planned_share ?? 60
  const headline = step.code === 'plan' ? t('time.wins.band.plan', 'Plan your day to start earning points')
    : step.code === 'goal' ? t('time.wins.band.goal_left', '{{count}} more tasks to reach today’s goal', { count: step.left })
      : step.code === 'sweep' ? t('time.wins.band.sweep_left', 'Finish the last {{count}} tasks for a clean sweep', { count: step.left })
        : t('time.wins.band.done', 'Everything planned is done. Great work!')
  const chip = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold'
  const placed = me.week.rank !== null && me.week.of !== null && me.week.of > 1
  // A figure as its icon and number: the whole sentence for a pointer (the title) and a screen reader.
  const words = {
    today: t('time.wins.band.today', 'Today: {{count}} points', { count: today.points }),
    week: `${t('time.wins.band.week', 'This week: {{count}} points', { count: me.week.points })}${placed ? ` · ${t('time.wins.place', 'Place {{rank}} of {{of}}', { rank: me.week.rank, of: me.week.of })}` : ''}`,
    planned: today.planned_pct === null ? '' : `${t('time.wins.band.planned', 'Day planned: {{pct}} %', { pct: today.planned_pct })}. ${t('time.wins.band.planned_hint', 'Plan at least {{share}} % of your working time for the planning bonus', { share })}`,
  }

  return (
    <section aria-label={t('time.wins.band.title', 'My progress')} data-goal-met={today.goal_met ? 'true' : 'false'}
      className={`space-y-2.5 rounded-2xl border px-3.5 py-3 shadow-a-sm ${today.goal_met ? 'time-gold-border time-gold-wash' : 'border-a-border bg-a-surface'}`}>
      {/* The goal and what earns the next points, with the way to Achievements. */}
      <div className="flex min-w-0 items-center gap-3.5">
        <GoalRing data={data} me={me} at="band" />
        <div className="min-w-0 flex-1">
          {today.goal_met && <p className="text-xs font-semibold uppercase tracking-wide time-gold-text">{t('time.wins.band.goal_met', 'Daily goal reached')}</p>}
          <p className="font-a-display text-lg leading-snug text-a-text">{headline}</p>
        </div>
        <IconButton size="sm" tone="accent" icon={ChevronRight} to="/time/wins" label={t('time.nav.wins', 'Achievements')} />
      </div>

      {/* The figures and the week day by day, on one line where they fit (since 2026-11-30 the band stands in My
          day's column beside the calendar). */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span data-chip="today" title={words.today} className={`${chip} time-gold-soft`}>
            <Star size={14} aria-hidden /><span aria-hidden>{today.points}</span><span className="sr-only">{words.today}</span>
          </span>
          <StreakChip streak={me.streak} short />
          {levelOf(me) && <LevelChip level={levelOf(me)!.level} className="px-2.5 py-0.5" />}
          <span data-chip="week" title={words.week} className={`${chip} bg-a-surface-2 text-a-text`}>
            <Trophy size={14} aria-hidden className="time-gold-text" />
            <span aria-hidden>{me.week.points}{placed && <span className="text-a-text-2"> · #{me.week.rank}</span>}</span>
            <span className="sr-only">{words.week}</span>
          </span>
          {today.planned_pct !== null && (
            <span data-chip="planned" title={words.planned} className={`${chip} ${today.day_planned ? 'time-gold-soft' : 'bg-a-surface-2 text-a-text-2'}`}>
              <CalendarCheck size={14} aria-hidden /><span aria-hidden>{today.planned_pct} %</span><span className="sr-only">{words.planned}</span>
            </span>
          )}
        </div>
        <WeekDots days={me.days} today={data.today} />
      </div>
    </section>
  )
}

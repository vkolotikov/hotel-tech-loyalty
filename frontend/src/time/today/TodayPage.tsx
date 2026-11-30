import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlarmClock, ArrowRight, CalendarCheck, CalendarPlus, CalendarRange, CircleDashed, Inbox, Moon, Pause, Play, Plus, Sparkles, StickyNote, Sun, Timer, Wand2 } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useTimeActions } from '../TimeActions'
import { useBoot } from '../TimeProvider'
import { VoiceButton } from '../ai/VoiceButton'
import { AskBox } from '../ai/AskBox'
import { ReviewCard } from '../ai/ReviewCard'
import { timeApi } from '../lib/api'
import { addDays } from '../lib/dates'
import { errorText } from '../lib/errors'
import { clockOf, dayLabel, duration, firstName, planned, weekdayName } from '../lib/format'
import { useRefresh } from '../lib/queries'
import { mayChange, meOf, rightsOf } from '../lib/rights'
import { rankSignals } from '../lib/signals'
import { assignmentOf, plannerApi } from '../lib/tasks'
import type { Task } from '../lib/types'
import { DayTimeline } from '../plan/DayTimeline'
import { PlanDialog } from '../plan/PlanDialog'
import { TaskTray } from '../plan/TaskTray'
import { useCalendarWrites } from '../plan/useCalendarWrites'
import { TaskCard, useTaskActions } from '../task/TaskCard'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { TextArea, TextInput } from '../ui/inputs'
import { AiButton } from '../ui/AiButton'
import { Page } from '../ui/Page'
import { QueryState } from '../ui/QueryState'
import { SignalList } from '../ui/SignalList'
import { StatRow, StatTile } from '../ui/StatTile'
import { useToast } from '../ui/Toast'
import { ProgressBand } from '../wins/ProgressBand'
import { WeekRecap } from '../wins/WeekRecap'
import { partOfDay, progressOf, timed, untimed, weekHeights } from './todayLogic'
import { PulseCard } from '../../workspace/pulse/PulseCard'

/**
 * My day (2026-11-09): what I am on now and next, my day on the clock, what has no time yet, what is overdue, what the
 * pool offers, the week at a glance and the day's note — with the quickest ways to add work (type it, say it, or let the
 * AI read it) and to plan the day with the AI.
 *
 * Since 2026-11-29 the day's calendar is the page's centre, the whole width: what has no time and what is overdue wait
 * over it as chips to drag onto an hour, and the rest (the assistant, the briefing, the pool, the week, the note) is a
 * row of cards under it. What a hand does on the calendar is written by the Planner's own `useCalendarWrites`.
 */
export function TodayPage() {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const refresh = useRefresh()
  const { openTask, openCapture } = useTimeActions()
  const today = useQuery({ queryKey: ['time', 'today'], queryFn: () => timeApi.today(), refetchInterval: 60_000 })
  // The venue's clock and weather for the card at the top (2026-11-09); the page stands without it.
  const pulse = useQuery({ queryKey: ['time', 'pulse'], queryFn: () => timeApi.pulse(), staleTime: 10 * 60_000, refetchInterval: 15 * 60_000, retry: false })
  const [planning, setPlanning] = useState(false)
  const [quick, setQuick] = useState('')
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }
  const data = today.data
  const me = data?.me ?? null
  const { clock, toggle } = useTaskActions()
  const lane = meOf(boot)
  const rights = rightsOf(boot)
  // Everything put on my calendar is mine: a task dragged in from a tray is given to me with its time.
  const calendar = useCalendarWrites({ date: boot.venue.today, personOf: () => lane })

  const add = useMutation({
    mutationFn: (title: string) => plannerApi.create({ title, task_date: boot.venue.today, priority: 'Normal', ...assignmentOf(lane) }),
    onSuccess: () => { setQuick(''); refresh(); toast(t('time.task.created', 'Task added')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  // An overdue task brought into today as it is (its time, if it had one, is kept by the server).
  const bring = useMutation({
    mutationFn: (task: Task) => plannerApi.move(task.id, { task_date: boot.venue.today, ...assignmentOf(lane) }),
    onSuccess: () => { refresh(); toast(t('time.today.brought', 'Moved into today')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  const take = useMutation({
    mutationFn: async (task: Task) => { await plannerApi.claim(task.id); return plannerApi.move(task.id, { task_date: boot.venue.today, ...assignmentOf(lane) }) },
    onSuccess: () => { refresh(); toast(t('time.today.taken', 'Added to your day')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })

  const part = partOfDay(data?.now ?? null)
  const greeting = {
    morning: t('time.today.morning', 'Good morning, {{name}}', { name: firstName(boot.staff.name) }),
    afternoon: t('time.today.afternoon', 'Good afternoon, {{name}}', { name: firstName(boot.staff.name) }),
    evening: t('time.today.evening', 'Good evening, {{name}}', { name: firstName(boot.staff.name) }),
  }[part]
  const planLabel = t('time.today.plan', 'Plan my day with AI')
  const progress = progressOf(me)
  const next = data?.next ?? null
  const signals = rankSignals(data?.signals ?? [], 5)
  const allTasks = [...(me?.tasks ?? []), ...(me?.overdue ?? [])]
  const names = { person: () => boot.staff.name, task: (id: number) => allTasks.find(x => x.id === id) }

  const waiting = untimed(me)
  const overdue = me?.overdue ?? []
  const planner = t('time.today.open_planner', 'Team planner')
  const loadState = me && me.load_pct !== null && me.load_pct > 100 ? 'over' : 'accent'

  return (
    <Page wide title={greeting} icon={part === 'evening' ? Moon : Sun} fact={dayLabel(boot.venue.today, i18n.language, 'long')}
      actions={(
        <>
          <IconButton tone="neutral" icon={CalendarRange} to={`/time/plan?date=${boot.venue.today}`} label={planner} />
          <AiButton onClick={() => setPlanning(true)} title={planLabel} aria-label={planLabel}>
            <Wand2 size={15} aria-hidden />{t('time.plan.short.me', 'Plan my day')}
          </AiButton>
        </>
      )}>
      <QueryState loading={today.isLoading} error={today.error} onRetry={() => void today.refetch()}>
        {data && (
          // The page measures itself (not the window), so the menu folded away gives the day the room it frees.
          <div className="@container">
            <div data-day-layout="" className="grid items-start gap-x-4 gap-y-3 @[60rem]:grid-cols-[minmax(0,1fr)_21rem] @[60rem]:grid-rows-[auto_1fr] @[90rem]:grid-cols-[minmax(0,1fr)_38rem]">

              {/* What the day stands at, first: now at the venue, what is next, the goal and the figures. */}
              <div data-day-lead="" className="grid min-w-0 content-start gap-3 @[60rem]:col-start-2 @[60rem]:row-start-1">
                <PulseCard pulse={pulse.data} greet={false} variant="strip" />
                {/* Recognition (2026-11-28): last week in short while the new one is young, then the daily goal, the
                    points and the streak. */}
                <WeekRecap />

                {next && (
                  <section data-next="" className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 shadow-a-sm ${next.running ? 'border-a-st-progress/40 bg-a-st-progress/8' : 'border-a-border bg-a-surface'}`}>
                    <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${next.running ? 'bg-a-st-progress/15 text-a-st-progress' : 'bg-a-accent/12 text-a-accent-text'}`}>
                      {next.running ? <Timer size={19} className="animate-pulse" /> : <ArrowRight size={19} />}
                    </span>
                    <button type="button" className="min-w-0 flex-1 basis-40 text-left" onClick={() => openTask(next)}>
                      <span className="block text-xs font-semibold uppercase tracking-wide text-a-text-2">{next.running ? t('time.today.now', 'On it now') : t('time.today.next', 'Up next')}</span>
                      <span className="block truncate font-a-display text-lg leading-snug text-a-text">{next.title}</span>
                      <span className="block truncate text-sm text-a-text-2">
                        {next.start_time ? `${next.start_time}–${next.end_time}` : t('time.task.no_time', 'No time yet')} · {duration(next.minutes, units)}
                        {next.running && next.started_at ? ` · ${t('time.today.since', 'since {{time}}', { time: clockOf(next.started_at, i18n.language, boot.venue.timezone) })}` : ''}
                      </span>
                    </button>
                    {next.running ? (
                      <div className="flex gap-2">
                        <Button variant="secondary" size="sm" onClick={() => clock.mutate({ task: next, action: 'pause' })}><Pause size={14} aria-hidden />{t('time.task.pause', 'Pause')}</Button>
                        <Button size="sm" onClick={() => clock.mutate({ task: next, action: 'finish' })}>{t('time.task.finish', 'Finish')}</Button>
                      </div>
                    ) : (
                      <Button size="sm" onClick={() => clock.mutate({ task: next, action: 'start' })}><Play size={14} aria-hidden />{t('time.task.start_clock', 'Start')}</Button>
                    )}
                  </section>
                )}

                <ProgressBand />

                <StatRow count={4} columns="grid-cols-2 @[90rem]:grid-cols-4" label={t('time.today.figures', 'Today in figures')}>
                  <StatTile dense icon={CalendarCheck} tone="success" label={t('time.today.done', 'Done today')} value={`${progress.done}/${progress.total}`}
                    bar={progress.donePct !== null ? { pct: progress.donePct, state: 'ok' } : undefined}
                    hint={progress.donePct !== null ? t('time.common.pct', '{{pct}} %', { pct: progress.donePct }) : undefined}
                    tip={progress.donePct !== null ? t('time.today.done_pct', '{{pct}} % of the day’s tasks', { pct: progress.donePct }) : t('time.today.nothing_yet', 'Nothing planned yet')} />
                  <StatTile dense icon={Timer} tone="progress" label={t('time.today.planned', 'Planned')} value={planned(me?.planned_minutes ?? 0, units)}
                    bar={me && me.load_pct !== null ? { pct: me.load_pct, state: loadState } : undefined}
                    tip={me ? t('time.today.of_capacity', 'of {{capacity}} ({{pct}} %)', { capacity: duration(me.capacity_minutes, units), pct: me.load_pct ?? 0 }) : undefined} />
                  <StatTile dense icon={AlarmClock} tone={overdue.length > 0 ? 'danger' : 'neutral'} label={t('time.today.overdue', 'Overdue')} value={overdue.length}
                    tip={t('time.today.overdue_tip', 'Open tasks from the last 30 days')} />
                  <StatTile dense icon={Inbox} tone="accent" label={t('time.today.pool', 'In the pool for you')} value={data.backlog.pool} to="/time/backlog"
                    tip={t('time.today.bucket', '{{count}} in your bucket', { count: data.backlog.mine })} />
                </StatRow>
              </div>

              {/* The day itself, in the centre: add work, what waits for an hour, and the calendar. It stays in sight
                  while the cards beside it scroll. */}
              <div data-day-main="" className="min-w-0 space-y-3 [--day-cal-max:max(24rem,calc(100dvh-14.25rem))] @[60rem]:sticky @[60rem]:top-3 @[60rem]:col-start-1 @[60rem]:row-span-2 @[60rem]:row-start-1 @[60rem]:flex @[60rem]:h-[max(32rem,calc(100dvh-9.25rem))] @[60rem]:flex-col @[60rem]:[--day-cal-max:100%]">
                {/* Add work the quickest way: type and press Enter, speak, or hand it to the AI. */}
                <form className="flex flex-wrap items-center gap-2 rounded-2xl border border-a-border bg-a-surface p-1.5 shadow-a-sm"
                  onSubmit={e => { e.preventDefault(); if (quick.trim()) add.mutate(quick.trim()) }}>
                  <Plus size={18} aria-hidden className="ml-2 shrink-0 text-a-text-2" />
                  <TextInput value={quick} onChange={e => setQuick(e.target.value)} maxLength={200} aria-label={t('time.today.quick', 'Add a task for today')}
                    placeholder={t('time.today.quick_hint', 'Add a task for today and press Enter…')} className="min-w-0 flex-1 border-0! shadow-none! focus:ring-0!" />
                  <button type="button" onClick={() => openCapture(boot.venue.today, quick)} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold time-ai-soft">
                    <Sparkles size={15} aria-hidden /><span className="hidden sm:inline">{t('time.today.with_ai', 'With AI')}</span>
                  </button>
                  {boot.features.voice && <VoiceButton big language={i18n.language} onText={words => openCapture(boot.venue.today, words)} label={t('time.today.speak', 'Say what needs doing')} />}
                </form>

                {/* What waits for an hour: the day's tasks without a time, and the open ones of earlier days. */}
                {(waiting.length > 0 || overdue.length > 0) && (
                  <div className="flex flex-wrap gap-3">
                    <TaskTray kind="untimed" title={t('time.today.untimed', 'Without a time')} icon={CircleDashed} onOpen={x => openTask(x)}
                      items={waiting.map(task => ({ task }))} line={t('time.today.untimed_line', 'Drag one onto an hour, or let the AI fit them into your day.')}
                      action={waiting.some(x => !x.done) ? <IconButton size="sm" tone="ai" icon={Sparkles} onClick={() => setPlanning(true)} label={t('time.today.fit_ai', 'Let the AI fit them in')} /> : undefined} />
                    <TaskTray kind="overdue" tone="danger" title={t('time.today.overdue_title', 'Overdue')} icon={AlarmClock} onOpen={x => openTask(x)}
                      items={overdue.map(task => ({ task, note: task.task_date ? dayLabel(task.task_date, i18n.language) : undefined }))}
                      line={t('time.today.overdue_line', 'Drag one onto an hour of today, or bring it in as it is.')}
                      itemAction={task => (
                        <button type="button" data-to-today="" disabled={bring.isPending} onClick={() => bring.mutate(task)}
                          aria-label={`${t('time.today.to_today_long', 'Bring into today')}: ${task.title}`} title={t('time.today.to_today_long', 'Bring into today')}
                          className="mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-a-accent-text hover:bg-a-accent/12"><CalendarPlus size={14} aria-hidden /></button>
                      )} />
                  </div>
                )}

                {/* My day on the clock. */}
                {me ? (
                  // Beside the cards the calendar takes what is left of the window's height, whatever waits over it.
                  <section aria-label={t('time.today.timeline', 'My day on the clock')} className="@[60rem]:min-h-0 @[60rem]:flex-1">
                    <DayTimeline now={data.now} viewKey={data.date} maxHeight="var(--day-cal-max)"
                      lanes={[{ key: me.key, name: t('time.today.timeline', 'My day on the clock'), works: me.works, window: me.window, tasks: timed(me), load_pct: me.load_pct, planned_minutes: me.planned_minutes, capacity_minutes: me.capacity_minutes }]}
                      extra={[...waiting, ...overdue]}
                      onOpen={task => openTask(task)}
                      onCreate={(_, start, minutes, title) => openTask(null, { task_date: boot.venue.today, start_time: start, person: boot.staff.key, ...(minutes ? { duration_minutes: String(minutes) } : {}), ...(title ? { title } : {}) })}
                      onQuickAdd={calendar.quickAdd} onChange={calendar.change} onToggle={task => toggle.mutate(task)}
                      mayChange={task => mayChange(rights, task)} />
                  </section>
                ) : <Card><p className="py-4 text-sm text-a-text-2">{t('time.today.not_on_team', 'You are not on the planner’s team list.')}</p></Card>}
              </div>

              {/* The rest of the day's cards, in two stacks where the column is wide (each stack as tall as its own
                  cards, so nothing waits under a taller neighbour), and under the calendar on a phone. */}
              <div data-day-more="" className="grid min-w-0 content-start items-start gap-3 @[40rem]:grid-cols-2 @[60rem]:col-start-2 @[60rem]:row-start-2 @[60rem]:grid-cols-1 @[90rem]:grid-cols-2">
                <div className="grid min-w-0 content-start gap-3">
                  {signals.length > 0 && (
                    <Card title={t('time.today.heads_up', 'Heads-up')} icon={AlarmClock} tone="pending">
                      <SignalList signals={signals} names={names} units={units} />
                    </Card>
                  )}
                  <AskBox />
                  <ReviewCard ask={{ kind: 'day', date: boot.venue.today, person: boot.staff.key }} title={t('time.today.briefing', 'AI briefing')}
                    line={t('time.today.briefing_line', 'A quick read of your day and what to change.')} />
                </div>

                <div className="grid min-w-0 content-start gap-3">
                  <Card title={t('time.today.week', 'My week')} icon={CalendarCheck} description={t('time.today.week_line', 'Planned time day by day. Press a day to open it.')}>
                    <div className="flex items-end gap-2" role="list" aria-label={t('time.today.week', 'My week')}>
                      {data.week.map((d, i) => (
                        <Link key={d.date} role="listitem" to={`/time/plan?date=${d.date}`} className="flex min-w-0 flex-1 flex-col items-center gap-1"
                          aria-label={`${dayLabel(d.date, i18n.language)}: ${duration(d.minutes, units)}, ${d.done}/${d.tasks}`}>
                          <span className="flex h-16 w-full items-end"><span className={`block w-full rounded-t-md ${d.date === data.date ? 'bg-a-accent' : 'bg-a-accent/35'}`} style={{ height: `${Math.max(4, weekHeights(data.week)[i])}%` }} /></span>
                          <span className={`text-xs ${d.date === data.date ? 'font-semibold text-a-text' : 'text-a-text-2'}`}>{weekdayName(i + 1, i18n.language)}</span>
                        </Link>
                      ))}
                    </div>
                  </Card>
                  <DayNote key={`${data.date}:${data.note ?? ''}`} date={data.date} initial={data.note ?? ''} />
                </div>

                {data.pool_top.length > 0 && (
                  <div className="col-span-full">
                    <Card title={t('time.today.from_pool', 'From the pool')} description={t('time.today.from_pool_line', 'Open work your skills allow. Take one into today.')} icon={Inbox}
                      action={<Link to="/time/backlog" className="text-sm font-semibold text-a-accent-text">{t('time.common.all', 'All')}</Link>}>
                      <div className="grid gap-2 @[90rem]:grid-cols-2">
                        {data.pool_top.map(task => (
                          <TaskCard key={task.id} task={task} compact onOpen={x => openTask(x)}
                            actions={<button type="button" disabled={take.isPending} onClick={() => take.mutate(task)} className="rounded-full bg-a-accent px-2.5 py-1 text-xs font-semibold text-a-accent-ink">{t('time.today.take', 'Take')}</button>} />
                        ))}
                      </div>
                    </Card>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </QueryState>
      {planning && <PlanDialog date={boot.venue.today} scope="me" onClose={() => setPlanning(false)} />}
      <TomorrowLink today={boot.venue.today} />
    </Page>
  )
}

/** The day's note for the whole team (the full admin's day note), saved when the person leaves the box. */
function DayNote({ date, initial }: { date: string; initial: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [text, setText] = useState(initial)
  const save = useMutation({
    mutationFn: (value: string) => plannerApi.saveDayNote(date, value),
    onSuccess: () => toast(t('time.common.saved', 'Saved')),
    onError: error => toast(errorText(t, error), 'danger'),
  })
  return (
    <Card title={t('time.today.note', 'Note for the day')} description={t('time.today.note_line', 'Everyone sees it on this day.')} icon={StickyNote}>
      <TextArea rows={2} value={text} onChange={e => setText(e.target.value)} onBlur={() => { if (text !== initial) save.mutate(text) }}
        aria-label={t('time.today.note', 'Note for the day')} placeholder={t('time.today.note_hint', 'An inspection at 15:00, a delivery, a guest to look after…')} />
    </Card>
  )
}

/** A quiet way to look at tomorrow. */
function TomorrowLink({ today }: { today: string }) {
  const { t } = useTranslation()
  return (
    <p className="text-center text-sm">
      <Link to={`/time/plan?date=${addDays(today, 1)}`} className="font-semibold text-a-accent-text">{t('time.today.tomorrow', 'Look at tomorrow')} →</Link>
    </p>
  )
}

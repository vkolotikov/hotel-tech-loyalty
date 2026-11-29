import { useMemo, useState, type DragEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AlarmClock, CalendarOff, CalendarRange, ChevronLeft, ChevronRight, CircleDashed, ClipboardList, Gauge, ListChecks, Plus, Sparkles, StickyNote, UserX, Users, Wand2,
} from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useTimeActions } from '../TimeActions'
import { useBoot } from '../TimeProvider'
import { ReviewCard } from '../ai/ReviewCard'
import { timeApi } from '../lib/api'
import { addDays, weekStart } from '../lib/dates'
import { errorText } from '../lib/errors'
import { dayLabel, duration, planned, weekdayName } from '../lib/format'
import { usePeople, usePersonName, useRefresh } from '../lib/queries'
import { rankSignals } from '../lib/signals'
import { mayChange, mayDrop, mayGive, rightsOf } from '../lib/rights'
import { assignmentOf, plannerApi } from '../lib/tasks'
import type { Board, Task, Week } from '../lib/types'
import { useTaskActions } from '../task/TaskCard'
import { TaskGlyph, taskTint, useTaskLook } from '../task/TaskGlyph'
import { Avatar } from '../ui/Avatar'
import { Card } from '../ui/Card'
import { DoneMark } from '../ui/DoneMark'
import { IconButton } from '../ui/IconButton'
import { InfoTip } from '../ui/InfoTip'
import { TextArea } from '../ui/inputs'
import { AiButton } from '../ui/AiButton'
import { Page } from '../ui/Page'
import { QueryState } from '../ui/QueryState'
import { SignalList } from '../ui/SignalList'
import { StatRow, StatTile } from '../ui/StatTile'
import { Tabs } from '../ui/Tabs'
import { useToast } from '../ui/Toast'
import { DayTimeline, DRAG } from './DayTimeline'
import { NOBODY, allTasks, cellOf, lanesOf, readQuery, step, untimedOf, weekPeople, type View } from './boardLogic'
import type { Slot } from './dragLogic'
import { Legend } from './Legend'
import { PlanDialog } from './PlanDialog'
import { TaskTray } from './TaskTray'
import { useCalendarWrites } from './useCalendarWrites'
import { WeekPlanDialog } from './WeekPlanDialog'
import { loadState } from './timeline'

/**
 * The Planner (2026-11-09): the team's day as lanes of hours, or its week as a grid of people and days. Drag a task to
 * another time, person or day; press an empty hour to add one; let the AI plan the day (a manager: the whole team) and
 * review it. Everything is the full admin's own planner data, moved through its own endpoints.
 */
export function PlanPage() {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const refresh = useRefresh()
  const { openTask, openCapture } = useTimeActions()
  const [search, setSearch] = useSearchParams()
  const q = readQuery(search, boot.venue.today)
  const people = usePeople().data?.people ?? []
  const [chosen, setChosen] = useState<null | 'me' | 'team' | 'person'>(null)
  // Find's "Plan my day with AI" lands here with ?ai=me (or ?ai=team): the dialog opens until it is closed.
  const asked = search.get('ai')
  const planning = chosen ?? (asked === 'team' && boot.staff.can.plan_team ? 'team' : asked === 'me' || asked === 'team' ? 'me' : null)
  const setPlanning = (next: null | 'me' | 'team' | 'person') => {
    setChosen(next)
    if (next === null && asked) {
      const params = new URLSearchParams(search)
      params.delete('ai')
      setSearch(params, { replace: true })
    }
  }
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }
  // The week's plan (2026-11-14): the days left of the week shown, the team's for whoever may plan for others.
  const [weekPlan, setWeekPlan] = useState<null | 'me' | 'team'>(null)
  // Find's "Plan the week with AI" lands here with ?view=week&ai=week: the team's week for whoever may plan for others.
  const weekPlanning = weekPlan ?? (asked === 'week' ? (boot.staff.can.plan_team ? 'team' : 'me') : null)
  const closeWeekPlan = () => {
    setWeekPlan(null)
    if (asked === 'week') {
      const params = new URLSearchParams(search)
      params.delete('ai')
      setSearch(params, { replace: true })
    }
  }
  const shownWeek = weekStart(q.date)
  // A week whose days have all passed still offers the week after it (the dialog's "next week").
  const weekOpen = addDays(shownWeek, 13) >= boot.venue.today

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') next.delete(k); else next.set(k, v) }
    setSearch(next)
  }

  const move = useMutation({
    mutationFn: ({ task, date, lane, start }: { task: Task; date: string; lane: string | null; start?: string | null }) => {
      const person = lane === null ? undefined : lane === NOBODY ? null : people.find(p => p.key === lane) ?? null
      return plannerApi.move(task.id, {
        task_date: date,
        ...(start !== undefined ? { start_time: start } : {}),
        ...(person !== undefined ? assignmentOf(person) : {}),
      })
    },
    onSuccess: () => { refresh(); toast(t('time.plan.moved', 'Moved')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  // In the `own` planning mode a staff member moves only their own and unassigned work, and only onto their own lane or
  // nobody's (PlanningMode); the server refuses the rest, so the page says so before it asks.
  const rights = rightsOf(boot)
  const tryMove = (task: Task, date: string, lane: string | null, start?: string | null) => {
    if (!mayDrop(rights, task, lane === null ? task.owner : lane === NOBODY ? null : lane)) {
      toast(t('time.errors.own_day_only', 'In this planner everyone plans only their own day. A manager can plan a colleague’s work.'), 'danger')
      return
    }
    move.mutate({ task, date, lane, start })
  }
  const laneFor = (lane: string) => (lane === NOBODY ? '' : mayGive(rights, lane) ? lane : boot.staff.key)

  // What a hand does on the day's calendar: moved, made longer or shorter, or typed on an hour (with Undo).
  const calendar = useCalendarWrites({
    date: q.date,
    personOf: lane => { const key = lane === NOBODY ? '' : laneFor(lane); return key ? people.find(p => p.key === key) ?? null : null },
    mayPut: (task, lane) => mayDrop(rights, task, lane === NOBODY ? null : lane),
  })

  const title = q.view === 'week'
    ? t('time.plan.week_of', 'Week of {{day}}', { day: dayLabel(weekStart(q.date), i18n.language) })
    : dayLabel(q.date, i18n.language, 'long')
  const personName = usePersonName()(q.person)
  // The AI's buttons say what is planned; "with AI" is their colour and wand, and their tooltip.
  const ai = {
    weekTeam: { short: t('time.plan.short.week_team', 'Plan the team’s week'), full: t('time.plan.plan_week_team_ai', 'Plan the team’s week with AI') },
    weekMe: { short: t('time.plan.short.week_me', 'Plan my week'), full: t('time.plan.plan_week_me_ai', 'Plan my week with AI') },
    team: { short: t('time.plan.short.team', 'Plan the team'), full: t('time.plan.plan_team_ai', 'Plan the team with AI') },
    me: { short: t('time.plan.short.me', 'Plan my day'), full: t('time.plan.plan_me_ai', 'Plan my day with AI') },
    person: { short: t('time.plan.short.person', 'Plan their day'), full: t('time.plan.plan_person_ai', 'Plan their day with AI') },
  }
  const how = [
    q.view === 'week'
      ? t('time.plan.week_hint', 'Drag a task to another day or person; press a cell’s empty space (or its Add) to add one there; press a day to open it.')
      : `${t('time.plan.calendar_hint', 'Drag a task to another time or person, or its edge to make it longer or shorter. Press an empty hour, or draw on it, to add one. Tasks without a time can be dragged onto the day.')} ${t('time.plan.keys_hint', 'Alt with the up and down arrows moves the task a quarter of an hour; with Shift it changes its length.')}`,
    t('time.plan.units_note', 'Times are the venue’s ({{zone}}).', { zone: boot.venue.timezone }),
    `${duration(boot.settings.minutes_per_day, units)} ${t('time.plan.standard_day', 'is the standard working day.')}`,
  ].join(' ')

  return (
    <Page wide icon={CalendarRange} title={t('time.plan.title', 'Planner')} fact={personName ? `${title} · ${personName}` : title}
      actions={q.view === 'week' ? (
        weekOpen ? (
          <>
            {boot.staff.can.plan_team && !q.person && (
              <AiButton onClick={() => setWeekPlan('team')} title={ai.weekTeam.full} aria-label={ai.weekTeam.full}><Wand2 size={15} aria-hidden />{ai.weekTeam.short}</AiButton>
            )}
            {(q.person === null || q.person === boot.staff.key) && (
              boot.staff.can.plan_team && !q.person
                ? <Button variant="secondary" onClick={() => setWeekPlan('me')} title={ai.weekMe.full} aria-label={ai.weekMe.full}><Wand2 size={15} aria-hidden />{ai.weekMe.short}</Button>
                : <AiButton onClick={() => setWeekPlan('me')} title={ai.weekMe.full} aria-label={ai.weekMe.full}><Wand2 size={15} aria-hidden />{ai.weekMe.short}</AiButton>
            )}
          </>
        ) : undefined
      ) : (
        <>
          {boot.staff.can.plan_team && !q.person && (
            <AiButton onClick={() => setPlanning('team')} title={ai.team.full} aria-label={ai.team.full}><Wand2 size={15} aria-hidden />{ai.team.short}</AiButton>
          )}
          {(q.person === null || q.person === boot.staff.key) && (
            boot.staff.can.plan_team
              ? <Button variant="secondary" onClick={() => setPlanning('me')} title={ai.me.full} aria-label={ai.me.full}><Wand2 size={15} aria-hidden />{ai.me.short}</Button>
              : <AiButton onClick={() => setPlanning('me')} title={ai.me.full} aria-label={ai.me.full}><Wand2 size={15} aria-hidden />{ai.me.short}</AiButton>
          )}
          {q.person && q.person !== boot.staff.key && boot.staff.can.plan_team && (
            <AiButton onClick={() => setPlanning('person')} title={ai.person.full} aria-label={ai.person.full}><Wand2 size={15} aria-hidden />{ai.person.short}</AiButton>
          )}
        </>
      )}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-full border border-a-border bg-a-surface p-1 shadow-a-sm">
          <button type="button" onClick={() => go({ date: step(q, -1) })} aria-label={t('time.plan.previous', 'Previous')} className="rounded-full p-1.5 text-a-text-2 hover:bg-a-surface-2 hover:text-a-text"><ChevronLeft size={16} aria-hidden /></button>
          <button type="button" onClick={() => go({ date: null })} className={`rounded-full px-3 py-1 text-sm font-semibold ${q.date === boot.venue.today ? 'bg-a-accent text-a-accent-ink' : 'text-a-text hover:bg-a-surface-2'}`}>{t('time.common.today', 'Today')}</button>
          <button type="button" onClick={() => go({ date: step(q, 1) })} aria-label={t('time.plan.next', 'Next')} className="rounded-full p-1.5 text-a-text-2 hover:bg-a-surface-2 hover:text-a-text"><ChevronRight size={16} aria-hidden /></button>
        </div>
        <input type="date" value={q.date} onChange={e => go({ date: e.target.value || null })} aria-label={t('time.plan.pick_day', 'Pick a day')}
          className="rounded-full border border-a-border bg-a-surface px-3 py-1.5 text-sm text-a-text shadow-a-sm" />
        <Tabs<View> label={t('time.plan.view', 'View')} value={q.view} onChange={v => go({ view: v === 'day' ? null : v })}
          items={[{ key: 'day', label: t('time.plan.day', 'Day') }, { key: 'week', label: t('time.plan.week', 'Week') }]} />
        <select value={q.person ?? ''} onChange={e => go({ person: e.target.value || null })} aria-label={t('time.plan.person', 'Person')}
          className="rounded-full border border-a-border bg-a-surface px-3 py-1.5 text-sm text-a-text shadow-a-sm">
          <option value="">{t('time.plan.everyone', 'The whole team')}</option>
          {people.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
        <div className="ml-auto flex items-center gap-1.5">
          <IconButton icon={CalendarOff} pressed={q.everyone} onClick={() => go({ all: q.everyone ? null : '1' })} label={t('time.plan.show_off', 'Show people who are off')} data-show-off="" />
          <InfoTip align="right" text={how} />
        </div>
      </div>

      {q.view === 'day'
        ? <DayView date={q.date} person={q.person} everyone={q.everyone} onChange={calendar.change} onQuickAdd={calendar.quickAdd}
            onCreate={(lane, start, minutes, title) => openTask(null, {
              task_date: q.date, start_time: start, person: laneFor(lane), ...(minutes ? { duration_minutes: String(minutes) } : {}), ...(title ? { title } : {}),
            })}
            mayChange={task => mayChange(rights, task)} mayGive={lane => lane === NOBODY || mayGive(rights, lane)}
            onOpen={task => openTask(task)} onCapture={() => openCapture(q.date)} />
        : <WeekView start={weekStart(q.date)} person={q.person} everyone={q.everyone}
            onMove={(task, date, lane) => tryMove(task, date, lane)}
            onOpenDay={date => go({ view: null, date })} onOpen={task => openTask(task)}
            onCreate={(date, lane) => openTask(null, { task_date: date, person: laneFor(lane) })} />}

      {weekPlanning && <WeekPlanDialog monday={shownWeek} team={weekPlanning === 'team'} onClose={closeWeekPlan} />}
      {planning && (
        <PlanDialog date={q.date < boot.venue.today ? boot.venue.today : q.date} scope={planning}
          person={planning === 'person' ? q.person ?? undefined : undefined} onClose={() => setPlanning(null)} />
      )}
    </Page>
  )
}

function DayView({ date, person, everyone, onChange, onQuickAdd, onCreate, onOpen, onCapture, mayChange: changeable, mayGive: giveable }: {
  date: string
  person: string | null
  everyone: boolean
  onChange: (task: Task, from: Slot | null, to: Slot) => void
  onQuickAdd: (lane: string, start: string, minutes: number, title: string) => void
  onCreate: (lane: string, start: string, minutes?: number, title?: string) => void
  onOpen: (task: Task) => void
  onCapture: () => void
  mayChange: (task: Task) => boolean
  mayGive: (lane: string) => boolean
}) {
  const { t, i18n } = useTranslation()
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }
  const day = useQuery<Board>({ queryKey: ['time', 'day', date, person], queryFn: () => timeApi.day(date, person), refetchInterval: 60_000 })
  const { toggle } = useTaskActions()
  const board = day.data
  const extraNames = useMemo(() => board?.people.map(p => ({ key: p.key, name: p.name })) ?? [], [board])
  const nameOf = usePersonName(extraNames)
  const lanes = board ? lanesOf(board, everyone || person !== null, t('time.plan.nobody', 'Nobody yet')) : []
  const untimed = board ? untimedOf(board) : []
  const tasks = board ? allTasks(board) : []
  const signals = board ? rankSignals(board.signals, 8) : []
  const names = { person: (key: string) => nameOf(key), task: (id: number) => tasks.find(x => x.id === id) }

  return (
    <QueryState loading={day.isLoading} error={day.error} onRetry={() => void day.refetch()}>
      {board && (
        <div className="space-y-3">
          <StatRow strip count={5} label={t('time.plan.figures', 'The day in figures')}>
            <StatTile icon={ListChecks} tone="success" label={t('time.plan.tasks', 'Tasks')} value={`${board.totals.done}/${board.totals.tasks}`} tip={t('time.plan.done_tip', 'Done, of all the day’s tasks')}
              bar={board.totals.tasks > 0 ? { pct: (board.totals.done / board.totals.tasks) * 100, state: 'ok' } : undefined} />
            <StatTile icon={Gauge} tone={loadState(board.totals.load_pct) === 'over' ? 'danger' : 'progress'} label={t('time.plan.team_load', 'Team load')}
              value={board.totals.load_pct !== null ? `${board.totals.load_pct}%` : '—'}
              bar={board.totals.load_pct !== null ? { pct: board.totals.load_pct, state: loadState(board.totals.load_pct) === 'over' ? 'over' : 'accent' } : undefined}
              hint={t('time.plan.load_of', '{{planned}} of {{capacity}}', { planned: planned(board.totals.planned_minutes, units), capacity: duration(board.totals.capacity_minutes, units) })} />
            <StatTile icon={UserX} tone={board.totals.unassigned > 0 ? 'pending' : 'neutral'} label={t('time.plan.unassigned', 'Nobody yet')} value={board.totals.unassigned} tip={t('time.plan.unassigned_tip', 'Tasks of the day without a person')} />
            <StatTile icon={CircleDashed} tone="neutral" label={t('time.plan.untimed', 'Without a time')} value={untimed.filter(u => !u.task.done).length} tip={t('time.plan.untimed_tip', 'Drag them onto the day')} />
            <StatTile icon={AlarmClock} tone={board.totals.overdue > 0 ? 'danger' : 'neutral'} label={t('time.plan.overdue', 'Overdue')} value={board.totals.overdue}
              tip={board.is_today ? t('time.plan.overdue_tip', 'Open from earlier days') : t('time.plan.overdue_today_tip', 'Counted for today')} />
          </StatRow>

          {/* The calendar, and beside it on a wide screen what the day needs a look at (the owner's design, 2026-11-29). */}
          <div data-day-layout="" className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="min-w-0 space-y-3">
              {/* What has no time yet waits over the calendar, to be dragged onto an hour. */}
              <TaskTray kind="untimed" title={t('time.plan.untimed', 'Without a time')} icon={CircleDashed} onOpen={onOpen}
                items={untimed.map(u => ({ task: u.task, note: u.name ?? t('time.plan.nobody', 'Nobody yet') }))}
                line={t('time.plan.untimed_line', 'Drag onto a person’s hour, or let the AI fit them in.')}
                action={<IconButton size="sm" tone="ai" icon={Sparkles} onClick={onCapture} label={t('time.plan.add_ai', 'Add with AI')} />} />

              {lanes.length === 0
                ? <Card><p className="py-8 text-center text-sm text-a-text-2">{t('time.plan.no_lanes', 'Nobody works this day. Show people who are off to plan for them.')}</p></Card>
                : (
                  <DayTimeline lanes={lanes} now={board.is_today ? board.now : null} extra={untimed.map(u => u.task)} viewKey={`${date}:${person ?? ''}`}
                    maxHeight="max(26rem, calc(100dvh - 17.5rem))"
                    onOpen={onOpen} onCreate={onCreate} onQuickAdd={onQuickAdd} onChange={onChange} onToggle={task => toggle.mutate(task)}
                    mayChange={changeable} mayGive={giveable} />
                )}
              <Legend />
            </div>

            <aside data-day-rail="" className="grid min-w-0 items-start gap-3 md:grid-cols-2 xl:grid-cols-1">
              <ReviewCard ask={{ kind: 'day', date, person }} title={t('time.plan.review', 'AI review of the day')} />
              {signals.length > 0 && (
                <Card title={t('time.plan.signals', 'Worth a look')} icon={AlarmClock} tone="pending" hint={signals.length}>
                  <SignalList signals={signals} names={names} units={units} />
                </Card>
              )}
              <DayNoteCard key={`${date}:${board.note ?? ''}`} date={date} note={board.note ?? ''} />
              <Link to="/time/backlog?tab=pool" data-pool-link="" title={t('time.plan.pool_line', '{{open}} open, {{day}} due by this day or this week.', { open: board.pool.open, day: board.pool.for_day })}
                className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-a-border bg-a-surface px-4 py-2 shadow-a-sm transition-colors hover:border-a-accent/40 focus-visible:outline-2 focus-visible:outline-a-accent">
                <ClipboardList size={16} aria-hidden className="shrink-0 text-a-text-2" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-a-text">{t('time.plan.pool', 'The open pool')}</span>
                <span className="sr-only">{t('time.plan.pool_line', '{{open}} open, {{day}} due by this day or this week.', { open: board.pool.open, day: board.pool.for_day })}</span>
                <span aria-hidden className="shrink-0 rounded-full bg-a-accent px-2 text-xs font-semibold leading-6 text-a-accent-ink">{board.pool.open}</span>
                <ChevronRight size={16} aria-hidden className="shrink-0 text-a-text-2" />
              </Link>
            </aside>
          </div>
          <p className="sr-only">{dayLabel(date, i18n.language)}</p>
        </div>
      )}
    </QueryState>
  )
}

function DayNoteCard({ date, note }: { date: string; note: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [text, setText] = useState(note)
  const save = useMutation({
    mutationFn: (value: string) => plannerApi.saveDayNote(date, value),
    onSuccess: () => toast(t('time.common.saved', 'Saved')),
    onError: error => toast(errorText(t, error), 'danger'),
  })
  return (
    <Card title={t('time.today.note', 'Note for the day')} description={t('time.today.note_line', 'Everyone sees it on this day.')} icon={StickyNote}>
      <TextArea rows={3} value={text} onChange={e => setText(e.target.value)} onBlur={() => { if (text !== note) save.mutate(text) }} aria-label={t('time.today.note', 'Note for the day')} />
    </Card>
  )
}

function WeekView({ start, person, everyone, onMove, onOpenDay, onOpen, onCreate }: {
  start: string
  person: string | null
  everyone: boolean
  onMove: (task: Task, date: string, lane: string) => void
  onOpenDay: (date: string) => void
  onOpen: (task: Task) => void
  onCreate: (date: string, lane: string) => void
}) {
  const { t, i18n } = useTranslation()
  const units = { h: t('time.common.h', 'h'), min: t('time.common.min', 'min') }
  const lookOf = useTaskLook()
  const week = useQuery<Week>({ queryKey: ['time', 'week', start, person], queryFn: () => timeApi.week(start, person) })
  const [over, setOver] = useState<string | null>(null)
  const data = week.data
  const rows = data ? weekPeople(data, everyone || person !== null) : []
  const byId = useMemo(() => new Map((data?.people ?? []).flatMap(p => p.days.flatMap(d => d.tasks)).concat((data?.unassigned ?? []).flatMap(u => u.tasks)).map(x => [x.id, x])), [data])
  const todayDate = data?.days.find(d => d.is_today)?.date ?? null

  const drop = (e: DragEvent<HTMLDivElement>, date: string, lane: string) => {
    e.preventDefault()
    setOver(null)
    const task = byId.get(Number(e.dataTransfer.getData(DRAG)))
    if (task) onMove(task, date, lane)
  }

  return (
    <QueryState loading={week.isLoading} error={week.error} onRetry={() => void week.refetch()}>
      {data && (
        <div data-week-grid="" className="time-scroll overflow-auto rounded-2xl border border-a-border bg-a-surface shadow-a-sm" style={{ maxHeight: 'max(26rem, calc(100dvh - 12rem))' }}>
          <div className="grid min-w-[980px]" style={{ gridTemplateColumns: '190px repeat(7, minmax(112px, 1fr))' }}>
            <div className="sticky left-0 top-0 z-30 flex items-center border-b border-r border-a-border bg-a-surface px-3 py-2 text-xs font-semibold text-a-text-2">
              <span className="inline-flex items-center gap-1.5"><Users size={14} aria-hidden />{t('time.plan.people', 'People')}</span>
            </div>
            {data.days.map(d => {
              const state = loadState(d.totals.load_pct)
              return (
                <button key={d.date} type="button" onClick={() => onOpenDay(d.date)} data-today={d.is_today ? '' : undefined}
                  className="sticky top-0 z-20 flex items-center gap-2 border-b border-r border-a-border bg-a-surface px-2 py-1.5 text-left last:border-r-0 hover:bg-a-surface-2">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-a-mono text-sm font-semibold ${d.is_today ? 'bg-a-accent text-a-accent-ink' : 'bg-a-surface-2 text-a-text'}`}>{Number(d.date.slice(8))}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-xs font-semibold ${d.is_today ? 'text-a-accent-text' : 'text-a-text'}`}>{weekdayName(d.weekday, i18n.language)}</span>
                    <span className="flex items-center gap-1.5 text-xs text-a-text-2">
                      <span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-a-surface-2"><span className={`block h-full rounded-full time-load-${state === 'none' ? 'ok' : state}`} style={{ width: `${Math.min(100, d.totals.load_pct ?? 0)}%` }} /></span>
                      <span className="font-a-mono">{d.totals.done}/{d.totals.tasks}</span>
                    </span>
                  </span>
                </button>
              )
            })}

            {rows.map(p => (
              <div key={p.key} className="contents">
                <div className="sticky left-0 z-10 flex items-start gap-2 border-b border-r border-a-border bg-a-surface px-3 py-2">
                  <Avatar name={p.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-a-text">{p.name}</p>
                    <p className="text-xs text-a-text-2">{planned(p.planned_minutes, units)} / {duration(p.capacity_minutes, units)}{p.load_pct !== null ? ` · ${p.load_pct}%` : ''}</p>
                  </div>
                </div>
                {p.days.map(d => {
                  const cell = cellOf(d.tasks)
                  const state = loadState(d.load_pct)
                  const id = `${p.key}|${d.date}`
                  return (
                    <div key={d.date} role="presentation"
                      onDragOver={e => { e.preventDefault(); setOver(id) }} onDragLeave={() => setOver(null)} onDrop={e => drop(e, d.date, p.key)}
                      // One press on the cell's empty space adds a task for that person and day (a task in it opens instead).
                      onClick={e => { if (e.target === e.currentTarget) onCreate(d.date, p.key) }}
                      className={`group/cell flex min-h-24 cursor-pointer flex-col gap-1 border-b border-r border-a-border p-1.5 last:border-r-0 hover:bg-a-surface-2/40 ${d.works ? (d.date === todayDate ? 'time-today-col' : '') : 'time-off-hours'} ${over === id ? 'time-drop' : ''}`}>
                      {d.works && d.capacity_minutes > 0 && (
                        <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-a-surface-2">
                          <span className={`block h-full time-load-${state === 'none' ? 'ok' : state}`} style={{ width: `${Math.min(100, d.load_pct ?? 0)}%` }} />
                        </span>
                      )}
                      {cell.shown.map(task => {
                        const look = lookOf(task)
                        return (
                          <button key={task.id} type="button" draggable onDragStart={e => { e.dataTransfer.setData(DRAG, String(task.id)); e.dataTransfer.effectAllowed = 'move' }}
                            onClick={() => onOpen(task)} title={task.title} data-done={task.done ? '' : undefined}
                            className="time-task flex w-full min-w-0 cursor-grab items-center gap-1 px-1.5 py-[3px] text-left text-xs" style={taskTint(look.color)}>
                            <TaskGlyph icon={look.icon} size={13} />
                            {task.start_time ? <span className="shrink-0 tabular-nums text-a-text-2">{task.start_time}</span> : null}
                            <span className="time-task-title min-w-0 flex-1 truncate font-semibold">{task.title}</span>
                            {task.done && <DoneMark done small />}
                          </button>
                        )
                      })}
                      {cell.more > 0 && <button type="button" onClick={() => onOpenDay(d.date)} className="self-start text-xs font-semibold text-a-accent-text">+{cell.more}</button>}
                      <AddInCell label={t('time.plan.add_here', 'Add a task for {{name}} on {{day}}', { name: p.name, day: dayLabel(d.date, i18n.language) })} onClick={() => onCreate(d.date, p.key)} />
                    </div>
                  )
                })}
              </div>
            ))}

            <div className="contents">
              <div className="sticky left-0 z-10 border-r border-a-border bg-a-surface px-3 py-2 text-sm font-semibold text-a-text-2">{t('time.plan.nobody', 'Nobody yet')}</div>
              {data.unassigned.map(u => {
                const cell = cellOf(u.tasks)
                const id = `${NOBODY}|${u.date}`
                return (
                  <div key={u.date} role="presentation" onDragOver={e => { e.preventDefault(); setOver(id) }} onDragLeave={() => setOver(null)} onDrop={e => drop(e, u.date, NOBODY)}
                    onClick={e => { if (e.target === e.currentTarget) onCreate(u.date, NOBODY) }}
                    className={`group/cell flex min-h-16 cursor-pointer flex-col gap-1 border-r border-a-border p-1.5 last:border-r-0 hover:bg-a-surface-2/40 ${u.date === todayDate ? 'time-today-col' : ''} ${over === id ? 'time-drop' : ''}`}>
                    {cell.shown.map(task => {
                      const look = lookOf(task)
                      return (
                        <button key={task.id} type="button" draggable onDragStart={e => { e.dataTransfer.setData(DRAG, String(task.id)); e.dataTransfer.effectAllowed = 'move' }}
                          onClick={() => onOpen(task)} title={task.title} data-done={task.done ? '' : undefined}
                          className="time-task flex w-full min-w-0 cursor-grab items-center gap-1 px-1.5 py-[3px] text-left text-xs" style={taskTint(look.color)}>
                          <TaskGlyph icon={look.icon} size={13} />
                          <span className="time-task-title min-w-0 flex-1 truncate font-semibold">{task.title}</span>
                          {task.done && <DoneMark done small />}
                        </button>
                      )
                    })}
                    {cell.more > 0 && <span className="text-xs text-a-text-2">+{cell.more}</span>}
                    <AddInCell label={t('time.plan.add_unassigned', 'Add a task for nobody yet on {{day}}', { day: dayLabel(u.date, i18n.language) })} onClick={() => onCreate(u.date, NOBODY)} />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </QueryState>
  )
}

/**
 * A cell's own "add" press in the week (2026-11-09: one click, not a double click): at the foot of the cell, shown while
 * the cell is pointed at or focused, and always on a touch screen, where nothing is pointed at.
 */
function AddInCell({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="mt-auto inline-flex items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-xs font-semibold text-a-text-2 opacity-100 hover:bg-a-surface-2 hover:text-a-text focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/cell:opacity-100">
      <Plus size={12} aria-hidden />{t('time.common.add', 'Add')}
    </button>
  )
}

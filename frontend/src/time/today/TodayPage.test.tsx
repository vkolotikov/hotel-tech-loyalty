import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TimeContext } from '../TimeProvider'
import type { Bootstrap, Lane, Task, Today } from '../lib/types'
import { PlanPage } from '../plan/PlanPage'
import { TodayPage } from './TodayPage'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en-GB' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const boot: Bootstrap = {
  name: 'HexaTech Time Planner',
  organization: { id: 7, name: 'Villa Riga', industry: 'hotel' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-11-04' },
  features: { time_management: true, voice: true },
  ai: { status: 'ok', percent: 10, ready: true, state: 'ready' },
  staff: { id: 3, key: 'u3', name: 'Anna Berzina', role: 'staff', can: { plan_team: false, edit_people: false, team_buckets: false, manage_settings: false, manage_templates: true } },
  settings: { window: { start: '09:00', end: '18:00' }, minutes_per_day: 480, days_per_week: 5, groups: [{ name: 'Housekeeping', icon: null, color: '#10b981' }], channels: [] },
  counts: { today_open: 2, overdue: 1, pool: 3 },
}

const task = (id: number, title: string, start: string | null, extra: Partial<Task> = {}): Task => ({
  id, title, description: null, task_date: '2026-11-04', start_time: start, end_time: start ? '10:00' : null, duration_minutes: 60, minutes: 60,
  status: 'todo', done: false, priority: 'Normal', priority_rank: 1, task_group: 'Housekeeping', task_category: null, assigned_to_user_id: 3,
  employee_name: 'Anna Berzina', owner: 'u3', subtasks: [], subtasks_done: 0, subtasks_total: 0, running: false, started_at: null,
  actual_minutes: null, recurring: false, pool_horizon: null, pool_due_date: null, overdue: false, updated_at: null, ...extra,
})

const me: Lane = {
  key: 'u3', user_id: 3, name: 'Anna Berzina', role: 'staff', manager: false, listed: true, has_account: true, skills: null, knowledge: '',
  prefers: { groups: [], tasks: [] }, works: true, window: { start: '09:00', end: '18:00' }, break_minutes: 30, capacity_minutes: 480,
  planned_minutes: 120, done_minutes: 0, tracked_minutes: 0, load_pct: 25, open_count: 2, done_count: 0, unscheduled: 1,
  tasks: [task(1, 'Rooms 101–105', '09:00', { running: true, status: 'in_progress' }), task(2, 'Linen order', null, { priority: 'High', priority_rank: 0 })],
  overdue: [task(5, 'Monday report', null, { task_date: '2026-11-02', overdue: true })],
}

const today: Today = {
  date: '2026-11-04', now: '12:00', window: { start: '09:00', end: '18:00' }, me, next: me.tasks[0],
  signals: [{ code: 'unscheduled_high', task: 2, person: 'u3' }],
  backlog: { mine: 1, pool: 3, pool_for_today: 1 }, pool_top: [task(9, 'Fix the gate', null, { task_date: null, owner: null })],
  week: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map((date, i) => ({ date, tasks: i, done: 0, minutes: i * 30 })),
  note: 'Inspection at 15:00',
}

function render(path: string, element: React.ReactElement, seed: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  seed(qc)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <TimeContext.Provider value={{ data: boot, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <Routes><Route path={path.split('?')[0]} element={element} /></Routes>
        </TimeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('My day', () => {
  const html = render('/time', <TodayPage />, qc => {
    qc.setQueryData(['time', 'today'], today)
    qc.setQueryData(['time', 'people'], { people: [], knowledge_max: 1000 })
  })

  it('greets by the venue’s clock and offers the AI plan', () => {
    expect(html).toContain('Good afternoon, Anna')
    // The AI's button says what it plans; "with AI" is its colour, its wand, and its name for a pointer and a screen reader.
    expect(html).toMatch(/title="Plan my day with AI" aria-label="Plan my day with AI"[^>]*>.*?Plan my day</)
  })

  it('keeps the header to one row: the day as a fact, no sentence under the title', () => {
    expect(html).toMatch(/<p data-page-fact="" class="[^"]*">Wednesday,? (4 November|November 4)<\/p>/)
    // The venue's time is the pulse card's and the timeline's; the header does not say it a third time.
    expect(html).not.toMatch(/data-page-fact=""[^>]*>[^<]*13:20/)
  })

  it('explains each card in an (i), not in a line under its title', () => {
    for (const sentence of ['Drag one onto an hour, or let the AI fit them into your day.', 'Drag one onto an hour of today, or bring it in as it is.', 'Everyone sees it on this day.']) {
      expect(html).toContain(`aria-label="${sentence}"`)
      expect(html).not.toContain(`<p class="truncate text-xs text-a-text-2">${sentence}</p>`)
    }
    // The figures are one compact row; what each counts is its tooltip.
    expect(html).toContain('role="group" aria-label="Today in figures"')
    expect(html).toMatch(/<div data-stat-tip="" tabindex="0" class="group\/tip[^"]*">.*?<span class="sr-only">Open tasks from the last 30 days<\/span>/)
    // The ways on are icons with their names.
    expect(html).toMatch(/<a aria-label="Team planner" title="Team planner"[^>]*href="\/time\/plan\?date=2026-11-04"/)
    expect(html).toMatch(/<button type="button" aria-label="Let the AI fit them in" title="Let the AI fit them in"/)
  })

  it('shows what is on now, the day on the clock, the untimed work and the overdue', () => {
    expect(html).toContain('On it now')
    expect(html).toContain('Rooms 101–105')
    expect(html).toContain('Without a time')
    expect(html).toContain('Linen order')
    expect(html).toContain('Monday report')
  })

  it('makes the day’s calendar the page’s centre, the whole width, worked by hand', () => {
    // The page is wide, and the calendar is its own scrolling view of one lane: mine.
    expect(html).toMatch(/^<div class="mx-auto w-full space-y-4[^"]*max-w-none"/)
    expect(html).toMatch(/<section aria-label="My day on the clock" class="@\[60rem\]:min-h-0 @\[60rem\]:flex-1"><div data-calendar="" class="time-scroll time-cal[^"]*overflow-auto[^"]*" style="max-height:var\(--day-cal-max\)/)
    expect(html.match(/data-lane="/g)).toHaveLength(1)
    expect(html).toMatch(/data-lane-body="u3" class="time-hours relative time-cal-add/)
    // My timed task: a block that opens, with its tick and an edge to drag at each end; the keys are said once.
    const block = /<div data-task="1" data-start="09:00" data-minutes="60"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(block).toMatch(/<button type="button" aria-label="09:00–10:00 Rooms 101–105" aria-describedby="time-cal-keys" aria-keyshortcuts="Alt\+ArrowUp Alt\+ArrowDown Alt\+Shift\+ArrowUp Alt\+Shift\+ArrowDown"/)
    expect(block).toMatch(/<button type="button" data-tick="" aria-pressed="false" aria-label="Mark done: Rooms 101–105" title="Mark done" class="time-tick [^"]*h-7 w-7[^"]*">/)
    expect(block).toMatch(/data-handle="start" title="Drag to change when it starts"/)
    expect(block).toMatch(/data-handle="end" title="Drag to make it longer or shorter"/)
    expect(html.match(/id="time-cal-keys"/g)).toHaveLength(1)
    expect(html).toMatch(/data-zoom="out"[^>]*aria-label="Smaller hours"/)
    expect(html).toMatch(/data-zoom="in"[^>]*aria-label="Taller hours"/)
    // The present time is on the hours' side.
    expect(html).toContain('data-now="12:00"')
  })

  it('draws a task as a card of its type’s colour with its icon, from one variable', () => {
    // The colour goes to the stylesheet as one variable; the wash, the edge and the icon's colour are time.css's.
    const block = /<div data-task="1" [^>]*>/.exec(html)?.[0] ?? ''
    expect(block).toMatch(/class="time-task group\/block absolute/)
    expect(block).toContain('--time-task:#10b981')
    expect(block).not.toMatch(/rounded-|border-a-border|shadow-a-sm|style="[^"]*background-color/)
    expect(block).toContain('title="Rooms 101–105 · Housekeeping"')
    // A running task shows its clock where its icon would be; its times are in the page's second text colour.
    const inside = /<div data-task="1" [^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(inside).toContain('data-task-icon="clock"')
    expect(inside).toMatch(/<span class="block w-full truncate text-xs leading-4 tabular-nums text-a-text-2">09:00–10:00<\/span>/)
    // On a card with the lane to itself the icon is the larger one, and so is the ring that ticks it done.
    expect(inside).toMatch(/<svg[^>]*width="18" height="18"[^>]*data-task-icon="clock"/)
    expect(inside).toMatch(/class="time-tick-ring grid shrink-0 place-items-center rounded-full h-5 w-5"/)
    // The chips show the type's icon; a high-priority task wears a red flag after its title.
    const flag = /data-tray-task="2".*?Linen order<\/span>(<svg[^>]*>)/.exec(html)?.[1] ?? ''
    expect(flag).toContain('data-flag="high"')
    expect(flag).toContain('text-a-danger')
    expect(html).toMatch(/<li draggable="true" data-tray-task="5" class="time-task [^"]*" style="--time-task:#10b981"><button[^>]*><svg[^>]*data-task-icon="bed-double"/)
    // In a list a task is a flat row with its icon on a square of its colour.
    expect(html).toMatch(/<div data-task-row="9" class="group flex min-w-0 items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors border-a-border bg-a-surface /)
    expect(html).toMatch(/<span aria-hidden="true" title="Housekeeping" class="time-task-chip grid h-7 w-7 shrink-0 place-items-center" style="--time-task:#10b981"><svg[^>]*data-task-icon="bed-double"/)
  })

  it('puts the calendar in the centre and the day’s figures and cards in a grid beside it, measured on the page itself', () => {
    // The page is a container: its columns ask its own width, so the menu folded away gives the day the room.
    expect(html).toMatch(/<div class="@container"><div data-day-layout="" class="grid items-start gap-x-4 gap-y-3 @\[60rem\]:grid-cols-\[minmax\(0,1fr\)_21rem\] @\[60rem\]:grid-rows-\[auto_1fr\] @\[90rem\]:grid-cols-\[minmax\(0,1fr\)_38rem\]">/)
    // In reading order: what the day stands at, the day itself, then the rest (on a phone they follow one another).
    const lead = html.indexOf('data-day-lead'), main = html.indexOf('data-day-main'), more = html.indexOf('data-day-more')
    expect(lead).toBeGreaterThan(-1)
    expect(lead).toBeLessThan(main)
    expect(main).toBeLessThan(more)
    const leadHtml = html.slice(lead, main), mainHtml = html.slice(main, more), moreHtml = html.slice(more)
    // Beside the calendar, first: now at the venue as one line, what I am on, and the four figures as small tiles
    // (two across, four where the column is wide) with a bar for what is done and for the load.
    expect(leadHtml).toMatch(/class="[^"]*@\[60rem\]:col-start-2 @\[60rem\]:row-start-1"/)
    expect(leadHtml).toContain('ws-sky-strip')
    expect(leadHtml).toContain('On it now')
    expect(leadHtml).toMatch(/role="group" aria-label="Today in figures" class="grid gap-2 grid-cols-2 @\[90rem\]:grid-cols-4"/)
    expect(leadHtml.match(/data-stat-bar="\d+"/g)).toEqual(['data-stat-bar="0"', 'data-stat-bar="25"'])
    expect(leadHtml).not.toContain('h-9 w-9')
    // In the centre: add work, what waits for an hour, and the calendar, which stays in sight and takes the window's
    // height that is left (its own measure when the cards are beside it).
    expect(mainHtml).toMatch(/class="[^"]*\[--day-cal-max:max\(24rem,calc\(100dvh-14\.25rem\)\)\] @\[60rem\]:sticky @\[60rem\]:top-3 @\[60rem\]:col-start-1 @\[60rem\]:row-span-2[^"]*@\[60rem\]:\[--day-cal-max:100%\]"/)
    expect(mainHtml).toContain('Add a task for today and press Enter…')
    expect(mainHtml).toContain('data-tray="untimed"')
    expect(mainHtml).toContain('data-calendar')
    expect(mainHtml).not.toContain('Today in figures')
    // The rest in two stacks: what needs a look with the AI, and the week with the note; then the pool across both.
    expect(moreHtml).toMatch(/class="[^"]*@\[40rem\]:grid-cols-2 @\[60rem\]:col-start-2 @\[60rem\]:row-start-2 @\[60rem\]:grid-cols-1 @\[90rem\]:grid-cols-2"/)
    expect(moreHtml.indexOf('Heads-up')).toBeLessThan(moreHtml.indexOf('AI briefing'))
    expect(moreHtml.indexOf('AI briefing')).toBeLessThan(moreHtml.indexOf('My week'))
    expect(moreHtml.indexOf('My week')).toBeLessThan(moreHtml.indexOf('Note for the day'))
    expect(moreHtml.indexOf('Note for the day')).toBeLessThan(moreHtml.indexOf('From the pool'))
  })

  it('keeps what waits for an hour over the calendar, as chips to drag onto it', () => {
    const untimed = /<section data-tray="untimed" data-tray-count="1"[^>]*>(.*?)<\/section>/.exec(html)?.[1] ?? ''
    expect(untimed).toMatch(/<li draggable="true" data-tray-task="2"/)
    expect(untimed).toContain('Linen order')
    const overdue = /<section data-tray="overdue" data-tray-count="1"[^>]*>(.*?)<\/section>/.exec(html)?.[1] ?? ''
    expect(overdue).toMatch(/<li draggable="true" data-tray-task="5"/)
    // An overdue one says its day, and can be brought into today as it is.
    expect(overdue).toMatch(/Mon,? 2 Nov|Mon,? Nov 2/)
    expect(overdue).toMatch(/<button type="button" data-to-today="" aria-label="Bring into today: Monday report" title="Bring into today"/)
    // The trays come before the calendar, the cards after it.
    expect(html.indexOf('data-tray="untimed"')).toBeLessThan(html.indexOf('data-calendar'))
    expect(html.indexOf('data-calendar')).toBeLessThan(html.indexOf('Note for the day'))
  })

  it('names the server’s signal and offers the pool, the week and the note', () => {
    expect(html).toContain('“Linen order” is high priority and has no time yet.')
    expect(html).toContain('Fix the gate')
    expect(html).toContain('Inspection at 15:00')
    expect(html).toContain('Say what needs doing')
  })

  it('shows the band of progress once recognition has answered, and none before or when it is off', () => {
    expect(html).not.toContain('aria-label="My progress"')
    const recognition = {
      mode: 'podium', manager: false, today: '2026-11-04', week: { from: '2026-11-02', to: '2026-11-08' },
      rules: { points: { task: 5 }, daily_goal: 3, planned_share: 60, day_task_cap: 15 },
      me: {
        person: 'u3', name: 'Anna Berzina',
        today: { planned: 2, done: 1, goal: 3, goal_met: false, sweep: false, day_planned: false, planned_pct: 25, important_done: 0, points: 12 },
        week: { points: 40, done: 3, important: 0, on_time_pct: 100, clocked: 0, days_goal: 0, days_sweep: 0, days_planned: 0, rank: 2, of: 3 },
        streak: 0, badges: [], last_week: null,
        days: today.week.map(d => ({ date: d.date, future: d.date > '2026-11-04', points: 0, planned: 0, done: 0, goal_met: false, sweep: false, day_planned: false })),
      },
      ranking: [], hidden: 0,
    }
    const seed = (qc: QueryClient) => {
      qc.setQueryData(['time', 'today'], today)
      qc.setQueryData(['time', 'people'], { people: [], knowledge_max: 1000 })
      qc.setQueryData(['time', 'recognition'], recognition)
    }
    const withBand = render('/time', <TodayPage />, seed)
    expect(withBand).toContain('aria-label="My progress"')
    expect(withBand).toContain('aria-label="Daily goal: 1 of 3 tasks done"')
    // The band sits above the day's figures.
    expect(withBand.indexOf('aria-label="My progress"')).toBeLessThan(withBand.indexOf('Done today'))
    expect(withBand).toContain('href="/time/wins"')
  })
})

describe('the Planner', () => {
  const board = {
    date: '2026-11-04', weekday: 3, today: '2026-11-04', is_today: true, now: '12:00', window: { start: '09:00', end: '18:00' },
    people: [me, { ...me, key: 'u4', user_id: 4, name: 'Boris Ozols', tasks: [task(3, 'Boiler check', '13:00', { owner: 'u4' })], overdue: [] }],
    unassigned: [task(4, 'Lobby flowers', null, { owner: null })],
    pool: { open: 2, for_day: 1 },
    totals: { tasks: 4, done: 0, planned_minutes: 240, capacity_minutes: 960, load_pct: 25, unassigned: 1, overdue: 1 },
    signals: [{ code: 'unassigned', value: 1 }], note: null,
  }
  const html = render('/time/plan', <PlanPage />, qc => {
    qc.setQueryData(['time', 'day', '2026-11-04', null], board)
    qc.setQueryData(['time', 'people'], { people: [], knowledge_max: 1000 })
  })

  it('draws a lane per person with their timed work and lists what has no time', () => {
    expect(html).toContain('Anna Berzina')
    expect(html).toContain('Boris Ozols')
    expect(html).toContain('Boiler check')
    expect(html).toContain('Lobby flowers')
    expect(html).toContain('1 task(s) today have nobody yet.')
  })

  it('offers a staff member the AI plan of their own day, not the team’s', () => {
    expect(html).toContain('Plan my day with AI')
    expect(html).not.toContain('Plan the team with AI')
  })

  it('says how the board works in the toolbar’s (i), and switches people who are off with an icon', () => {
    // One sentence of how, the venue's zone and the standard day: asked for, not printed under the board.
    expect(html).toMatch(/aria-label="Drag a task to another time or person, or its edge to make it longer or shorter\. Press an empty hour, or draw on it, to add one\. Tasks without a time can be dragged onto the day\. Alt with the up and down arrows moves the task a quarter of an hour; with Shift it changes its length\. Times are your business’s \(Europe\/Riga\)\. 8 h is the standard working day\."/)
    expect(html).not.toMatch(/<p class="text-xs text-a-text-2">Press an empty hour/)
    expect(html).toMatch(/<button type="button" aria-label="Show people who are off" title="Show people who are off" aria-pressed="false"[^>]*data-show-off=""/)
    // The day's figures, each with what it counts as its tooltip.
    expect(html).toContain('role="group" aria-label="The day in figures"')
    expect(html).toContain('<span class="sr-only">Tasks of the day without a person</span>')
    // The pool is one row that leads to it.
    expect(html).toMatch(/<a data-pool-link="" title="[^"]*open, [^"]*due by this day or this week\."[^>]*href="\/time\/backlog\?tab=pool"/)
  })

  it('draws the day as one calendar the whole width, and lets a staff member change only their own work', () => {
    // Every person a lane that grows to fill the width (nobody's lane is drawn only when a task with a time has nobody).
    expect(html.match(/data-lane="[^"]*" class="[^"]*min-w-40 flex-1 basis-40/g)).toHaveLength(2)
    expect(html).toMatch(/data-lane="u3".*data-lane="u4"/s)
    // In "own" planning a colleague's task opens but has no tick to press nor an edge to drag, and their hours offer no add.
    const mine = /<div data-task="1" [^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    const theirs = /<div data-task="3" [^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(mine).toContain('data-handle="end"')
    expect(theirs).not.toContain('data-handle')
    expect(theirs).toMatch(/<button type="button" data-tick="" disabled="" aria-pressed="false"/)
    expect(theirs).not.toContain('aria-keyshortcuts')
    // Their task shows its type's icon (mine is on the clock and shows that instead).
    expect(theirs).toContain('data-task-icon="bed-double"')
    // Day and Week are one segmented control, the chosen one filled.
    expect(html).toMatch(/<div role="group" aria-label="[^"]*" data-segmented="" class="inline-flex[^"]*rounded-lg border border-a-border bg-a-surface p-0.5[^"]*"><button type="button" aria-pressed="true"[^>]*rounded-md[^>]*bg-a-accent text-a-accent-ink/)
    expect(html).toMatch(/data-lane-body="u3" class="time-hours relative time-cal-add/)
    expect(html).toMatch(/data-lane-body="u4" class="time-hours relative\s+"/)
    // The owner's design (2026-11-29): the figures are one strip with a bar for what is done and for the load; the
    // calendar has the day's cards beside it — the AI's review first — and under it what its marks mean.
    expect(html).toMatch(/role="group" aria-label="The day in figures" data-stat-strip=""/)
    expect(html.match(/data-stat-bar="/g)).toHaveLength(2)
    expect(html).toMatch(/data-stat-bar="25"[^>]*><span class="block h-full rounded-full bg-a-accent"/)
    const rail = /<aside data-day-rail=""[^>]*>(.*?)<\/aside>/s.exec(html)?.[1] ?? ''
    expect(rail.indexOf('AI review of the day')).toBeGreaterThan(-1)
    expect(rail.indexOf('AI review of the day')).toBeLessThan(rail.indexOf('Worth a look'))
    expect(rail.indexOf('Worth a look')).toBeLessThan(rail.indexOf('Note for the day'))
    expect(rail.indexOf('Note for the day')).toBeLessThan(rail.indexOf('data-pool-link'))
    expect(rail).toContain('time-ai-feature')
    expect(html.indexOf('data-calendar')).toBeLessThan(html.indexOf('data-legend'))
    expect(html.indexOf('data-legend')).toBeLessThan(html.indexOf('data-day-rail'))
    const legend = /<div data-legend=""[^>]*>(.*?)<\/div>/s.exec(html)?.[1] ?? ''
    expect(legend).toMatch(/Task type<\/span><span class="time-task-chip[^"]*" style="--time-task:#10b981"><svg[^>]*data-task-icon="bed-double"[^>]*>.*?<\/svg>Housekeeping/)
    expect(legend).toMatch(/Priority<\/span>.*High.*Low/)
    // A lane's head: the name over its load, a short bar with its figure; the half hours are named beside the hours.
    expect(html).toMatch(/data-lane-head=""><span[^>]*>.*?<\/span><div class="min-w-0 flex-1" title="Anna Berzina">/)
    expect(html).toMatch(/data-lane-load="ok"[^>]*>.*?<\/span><span class="shrink-0 font-a-mono text-xs leading-none text-a-text-2">25%<\/span>/)
    expect(html).toMatch(/data-half=""[^>]*>09:30<\/span>/)
    // What has no time waits over the calendar with whose it is.
    const tray = /<section data-tray="untimed" data-tray-count="2"[^>]*>(.*?)<\/section>/.exec(html)?.[1] ?? ''
    expect(tray).toContain('Lobby flowers')
    expect(tray).toContain('Nobody yet')
    expect(html.indexOf('data-tray="untimed"')).toBeLessThan(html.indexOf('data-calendar'))
  })
})

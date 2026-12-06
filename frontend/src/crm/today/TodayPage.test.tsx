import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CrmContext } from '../CrmProvider'
import type { Bootstrap, Home, SetupProgress, Today } from '../lib/types'
import { StartPage } from '../start/StartPage'
import { nextStep, progressShare } from '../start/startLogic'
import { Highlights } from './Highlights'
import { KpiStrip } from './KpiStrip'
import { Momentum } from './Momentum'
import { TodayPage } from './TodayPage'
import {
  activityTarget, chatRows, figuresOf, firstName, followUpRows, greetingOf, hasMore, needCounts, needTabOf, nextActivityPage, taskRows, venueClock,
} from './todayLogic'
import { activityIcon, activityLabel } from './todayWords'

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

const ZONE = 'Europe/Riga'

const boot = (setup: Bootstrap['setup'] = { done: 6, total: 6, complete: true }): Bootstrap => ({
  name: 'HexaTech CRM',
  organization: { id: 7, name: 'Villa Riga', industry: 'hotel' },
  accent: null,
  venue: { timezone: ZONE, today: '2026-11-07', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 3, name: 'Anna Berzina', role: 'staff', can: { manage_bot: false, manage_widget: false, manage_pipelines: false, manage_canned: false, manage_team: false, delete_records: true } },
  widget: null,
  counts: { chats_waiting: 2, leads_new: 1, tasks_due: 2 },
  setup,
})

const today: Today = {
  today: '2026-11-07',
  chats: {
    waiting: 3, open: 5, unassigned: 1,
    list: [
      { id: 12, name: 'Marta Ozola', email: null, channel: 'widget', intent: null, assigned_to: null, last_at: '2026-11-07T09:00:00+00:00', excerpt: 'Do you have a room on Friday?' },
      { id: 13, name: null, email: 'jan@example.test', channel: 'widget', intent: null, assigned_to: { id: 3, name: 'Anna' }, last_at: '2026-11-07T08:00:00+00:00', excerpt: null },
    ],
  },
  leads: {
    open: 9, new: 1, due_today: 1, overdue: 1,
    follow_ups: [
      { id: 41, name: 'Bo Berg', company: 'Berg AB', status: 'New', value: 1200, task_type: 'call', task_note: 'Call about the offer', due: '2026-11-03', overdue: true },
      { id: 42, name: 'Ilze', company: null, status: 'Proposal', value: null, task_type: 'email', task_note: null, due: '2026-11-07', overdue: false },
    ],
    new_list: [{ id: 50, name: 'Peter', company: null, status: 'New', source: 'Website', value: 300, created_at: '2026-11-07T07:00:00+00:00' }],
  },
  tasks: {
    due_today: 2, overdue: 1,
    list: [
      { id: 7, type: 'call', title: 'Call the florist', due_at: '2026-11-05T08:00:00+00:00', overdue: true, inquiry_id: null, guest_id: null, contact: null },
      { id: 8, type: 'meeting', title: 'Show the hall', due_at: '2026-11-07T12:30:00+00:00', overdue: false, inquiry_id: 41, guest_id: null, contact: 'Bo Berg' },
      { id: 9, type: 'todo', title: 'Send the menu', due_at: '2026-11-06T22:00:00+00:00', overdue: false, inquiry_id: null, guest_id: null, contact: null },
    ],
  },
  pipeline: { open_count: 9, open_value: 25000 },
  week: { conversations: 40, ai_resolved: 18, leads_from_chat: 6 },
}

function render(element: ReactElement, seed: (qc: QueryClient) => void, value: Bootstrap = boot(), at = '/crm') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  seed(qc)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <CrmContext.Provider value={{ data: value, isLoading: false, isError: false, error: null, refetch: () => {} }}>{element}</CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Today’s decisions', () => {
  it('greets by the venue’s hour and the first name', () => {
    expect(greetingOf(5)).toBe('morning')
    expect(greetingOf(11)).toBe('morning')
    expect(greetingOf(12)).toBe('afternoon')
    expect(greetingOf(17)).toBe('afternoon')
    expect(greetingOf(18)).toBe('evening')
    expect(greetingOf(2)).toBe('evening')
    expect(firstName('  Anna Berzina ')).toBe('Anna')
    expect(firstName(null)).toBe('')
  })

  it('reads the venue’s clock in its zone', () => {
    expect(venueClock(new Date('2026-11-07T22:30:00Z'), ZONE)).toEqual({ date: '2026-11-08', time: '00:30', hour: 0 })
    expect(venueClock(new Date('2026-11-07T09:05:00Z'), 'Nowhere/Else').time).toMatch(/^\d{2}:\d{2}$/)
  })

  it('shows only the figures that are not nought, never a row of zeros', () => {
    expect(figuresOf(today)).toEqual(['open_chats', 'new_leads', 'pipeline'])
    const quiet = { ...today, chats: { ...today.chats, open: 0 }, leads: { ...today.leads, new: 0 }, pipeline: { open_count: 0, open_value: 0 } }
    expect(figuresOf(quiet)).toEqual([])
    expect(figuresOf({ ...quiet, pipeline: { open_count: 2, open_value: 0 } })).toEqual(['pipeline'])
  })

  it('counts each tab as the server did and opens the first with work, unless the address names one', () => {
    const counts = needCounts(today)
    expect(counts).toEqual({ chats: 3, follow_ups: 2, tasks: 3 })
    expect(needTabOf(null, counts)).toBe('chats')
    expect(needTabOf(null, { ...counts, chats: 0 })).toBe('follow_ups')
    expect(needTabOf(null, { chats: 0, follow_ups: 0, tasks: 1 })).toBe('tasks')
    expect(needTabOf(null, { chats: 0, follow_ups: 0, tasks: 0 })).toBe('chats')
    expect(needTabOf('tasks', counts)).toBe('tasks')
    expect(needTabOf('nonsense', { ...counts, chats: 0 })).toBe('follow_ups')
  })

  it('orders each tab: the chat waiting longest, overdue follow-ups oldest first, then today’s', () => {
    expect(chatRows(today).map(c => c.id)).toEqual([13, 12])
    expect(followUpRows(today).map(f => f.id)).toEqual([41, 42])
    const later = { ...today, leads: { ...today.leads, follow_ups: [today.leads.follow_ups[1], { ...today.leads.follow_ups[0], id: 40, due: '2026-11-05' }, today.leads.follow_ups[0]] } }
    expect(followUpRows(later).map(f => f.id)).toEqual([41, 40, 42])
  })

  it('orders your tasks: overdue first, then today’s by the venue’s clock, then those without a time', () => {
    // 22:00 UTC is midnight in Riga: a task set for the day, without a time.
    expect(taskRows(today, ZONE).map(r => [r.task.id, r.time])).toEqual([[7, '10:00'], [8, '14:30'], [9, null]])
  })

  it('opens a line of the team’s activity on its lead, else its contact, else its chat', () => {
    expect(activityTarget({ lead: { id: 4, name: 'Bo', company: null, status: 'New' }, contact: { id: 9, name: 'Bo' }, conversation_id: 3 })).toEqual({ kind: 'lead', id: 4 })
    expect(activityTarget({ lead: null, contact: { id: 9, name: 'Bo' }, conversation_id: 3 })).toEqual({ kind: 'contact', id: 9 })
    expect(activityTarget({ lead: null, contact: null, conversation_id: 3 })).toEqual({ kind: 'chat', id: 3 })
    expect(activityTarget({ lead: null, contact: null, conversation_id: null })).toBeNull()
    expect(nextActivityPage({ meta: { current_page: 1, last_page: 3, total: 20 } })).toBe(2)
    expect(nextActivityPage({ meta: { current_page: 3, last_page: 3, total: 20 } })).toBeUndefined()
    expect(nextActivityPage(undefined)).toBeUndefined()
    const t = ((_: string, fallback: string) => fallback) as never
    expect(activityLabel(t, 'task_completed')).toBe('Task done')
    expect(activityLabel(t, 'whatever')).toBe('Update')
    expect(activityIcon('call')).not.toBe(activityIcon('system'))
  })

  it('says when the server holds more than the rows shown', () => {
    expect(hasMore(3, 2)).toBe(true)
    expect(hasMore(2, 2)).toBe(false)
  })
})

const valuation = (amount: string) => ({ currency: 'EUR', amount, converted: false, rate_date: null, missing_currency: 0, missing_rate: 0, groups: [] })

const home: Home = {
  days: 30, from: '2026-10-09', to: '2026-11-07', before: { from: '2026-09-09', to: '2026-10-08' },
  series: {
    dates: ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'],
    leads: [2, 5, 3, 0, 4], won: [0, 1, 0, 2, 0], lost: [1, 0, 0, 0, 1], chats: [9, 12, 7, 4, 10],
  },
  totals: {
    leads: { now: 97, before: 80 }, won: { now: 13, before: 13 }, lost: { now: 7, before: 13 }, chats: { now: 420, before: 500 },
    ai_resolved: { now: 189, before: 0 }, leads_from_chat: { now: 31, before: 20 },
  },
  won_value: { now: valuation('48200.00'), before: valuation('0.00') },
  my_day: { done: 3, due: 1 },
  since: { at: '2026-01-01T06:00:00+00:00', leads: 2, chats: 5, won: 1 },
  highlights: [
    { code: 'wins_week', count: 3, lead: { id: 9, name: 'Bo Berg' } },
    { code: 'top_source', source: 'Website', count: 40, total: 97, share: 41 },
  ],
}

const seeded = (qc: QueryClient) => {
  qc.setQueryData(['crm', 'today'], today)
  qc.setQueryData(['crm', 'home', 30, null], home)
}

describe('Today, rendered', () => {
  it('greets in the hero, with the state of the day as chips and the ways to add', () => {
    const html = render(<TodayPage />, seeded)
    expect(html).toMatch(/<h1[^>]*>Good (morning|afternoon|evening), Anna<\/h1>/)
    expect((html.match(/<h1/g) ?? []).length).toBe(1)
    expect(html).toMatch(/data-need="chats"[^>]*title="Show Chats waiting"/)
    expect(html).toMatch(/data-need="follow_ups"/)
    expect(html).toMatch(/data-need="tasks"/)
    expect(html).toContain('Add a lead')
    expect(html).toContain('Add a task')
    expect(html).toContain('href="/crm/team"')
    // The clock waits for the pulse's zone (its own case below); the place is the venue's zone's city until then.
    expect(html).not.toContain('The time now')
    expect(html).toContain('Riga')
    expect(html).not.toContain('href="#')
  })

  it('reads the hero’s clock and day in the pulse’s zone once the pulse is known', () => {
    // A venue that named no zone (the bootstrap's UTC) whose place is thirteen hours ahead: on its side of midnight.
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T11:30:00Z'))
    try {
      const unnamed = { ...boot(), venue: { ...boot().venue, timezone: 'UTC' } }
      // A pulse that could not be read: the bootstrap's zone, and the page stands.
      const failed = render(<TodayPage />, qc => {
        seeded(qc)
        qc.getQueryCache().build(qc, { queryKey: ['crm', 'pulse'] }).setState({ status: 'error', error: new Error('down'), errorUpdateCount: 1, fetchStatus: 'idle' })
      }, unnamed)
      expect(failed).toContain('The time now: 11:30')
      expect(failed).toContain('Saturday 5 December')
      const pulse = { timezone: 'Pacific/Auckland', timezone_source: 'place', now: '2026-12-06T00:30:00+13:00', today: '2026-12-06', place: { name: 'Auckland', country: 'NZ', source: 'location' }, weather: null }
      const after = render(<TodayPage />, qc => { seeded(qc); qc.setQueryData(['crm', 'pulse'], pulse) }, unnamed)
      expect(after).toContain('The time now: 00:30')
      expect(after).toContain('Sunday 6 December')
      expect(after).toContain('Auckland')
      expect(after).not.toContain('The time now: 11:30')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows your own day as a ring and what came in since the last visit', () => {
    const html = render(<TodayPage />, seeded)
    expect(html).toContain('aria-label="Your day: 3 of 4 done"')
    expect(html).toContain('75 %')
    expect(html).toContain('Since your last visit')
    expect(html).toContain('leads +2 · chats +5 · won 1')
    const allDone = render(<TodayPage />, qc => { seeded(qc); qc.setQueryData(['crm', 'home', 30, null], { ...home, my_day: { done: 4, due: 0 }, since: null }) })
    expect(allDone).toContain('data-day="complete"')
    expect(allDone).toContain('All done: 4')
    expect(allDone).not.toContain('Since your last visit')
  })

  it('shows the six figures of the period, each with its move, its days and its way on', () => {
    const html = render(<TodayPage />, seeded)
    for (const key of ['leads', 'won', 'win_rate', 'won_value', 'chats', 'ai_resolved']) expect(html).toContain(`data-kpi="${key}"`)
    expect(html).toMatch(/aria-pressed="true"[^>]*>30 days</)
    // The element's own text is the server's figure: the count-up only writes over it for a moment.
    expect(html).toContain('<span>97</span>')
    expect(html).toContain('21 % more than the 30 days before')
    expect(html).toContain('<span>65 %</span>')
    expect(html).toContain('Won 13 · lost 7')
    expect(html).toContain('€48,200')
    expect(html).toContain('Deals won: 13')
    expect(html).toContain('45 % of the chats')
    expect(html).toContain('aria-label="New leads, day by day"')
    expect(html).toContain('href="/crm/insights?days=30&amp;tab=pipeline"')
    expect(html).toContain('href="/crm/deals"')
  })

  it('keeps the period the address names', () => {
    const html = render(<TodayPage />, qc => { qc.setQueryData(['crm', 'today'], today); qc.setQueryData(['crm', 'home', 7, null], { ...home, days: 7 }) }, boot(), '/crm?days=7')
    expect(html).toMatch(/aria-pressed="true"[^>]*>7 days</)
    expect(html).toContain('21 % more than the 7 days before')
  })

  it('draws the period day by day, with the same figures as a table', () => {
    const html = render(<TodayPage />, seeded)
    expect(html).toMatch(/role="tab" id="crm-momentum-leads" aria-selected="true"/)
    expect(html).toContain('<caption>Momentum: Leads</caption>')
    expect(html).toContain('<th scope="row">4 Nov</th><td>5</td>')
    const closed = render(<TodayPage />, seeded, boot(), '/crm?chart=closed')
    expect(closed).toMatch(/id="crm-momentum-closed" aria-selected="true"/)
    expect(closed).toContain('<th scope="row">6 Nov</th><td>2</td><td>0</td>')
  })

  it('tells what stands out, one at a time, each with its way on', () => {
    const html = render(<TodayPage />, seeded)
    expect(html).toContain('data-highlight="wins_week"')
    expect(html).toContain('Won in the last 7 days: 3')
    expect(html).toContain('The latest: Bo Berg.')
    expect(html).toContain('href="/crm?lead=9"')
    expect(html).toContain('Highlight 2 of 2')
    expect(html).not.toContain('data-highlight="top_source"')
    const none = render(<TodayPage />, qc => { seeded(qc); qc.setQueryData(['crm', 'home', 30, null], { ...home, highlights: [] }) })
    expect(none).toContain('Nothing stands out yet')
  })

  it('says what is live now, each row its list, and where the pipeline’s leads stand', () => {
    const html = render(<TodayPage />, qc => {
      seeded(qc)
      qc.setQueryData(['crm', 'visitors', 'stats'], { online: 4, offline: 10, leads: 2, total: 14 })
      qc.setQueryData(['crm', 'insights', 'pipelines'], [{
        id: 1, name: 'Projects', is_default: true, sort_order: 1, inquiries_count: 9,
        stages: [
          { id: 1, name: 'New enquiry', kind: 'open', sort_order: 1, inquiries_count: 6 }, { id: 2, name: 'Proposal sent', kind: 'open', sort_order: 2, inquiries_count: 3 },
          { id: 3, name: 'Won', kind: 'won', sort_order: 3, inquiries_count: 20 },
        ],
      }])
    })
    expect(html).toContain('Live now')
    expect(html).toMatch(/data-live="online"[\s\S]*?On the website now[\s\S]*?<span>4<\/span>/)
    expect(html).toContain('href="/crm/inbox?unassigned=1"')
    expect(html).toContain('Chats with nobody')
    expect(html).toContain('Open pipeline')
    expect(html).toContain('9 open')
    expect(html).toContain('New enquiry')
    expect(html).toContain('Proposal sent')
    expect(html).not.toMatch(/<li[^>]*>[^<]*<div[^>]*>[^<]*<span[^>]*>Won<\/span>/)
    // A plan without live visitors leaves the row out, never a nought.
    const without = render(<TodayPage />, seeded, { ...boot(), features: { chatbot: true, engagement: false, ai_capture: true } })
    expect(without).not.toContain('data-live="online"')
  })

  it('stands when the period’s figures cannot be read: what needs you now is still there', () => {
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], today))
    expect(html).toMatch(/Good (morning|afternoon|evening), Anna/)
    expect(html).toMatch(/role="tab" id="crm-need-chats" aria-selected="true"/)
    expect(html).not.toContain('data-kpi=')
  })

  it('says so quietly where the period’s figures failed: one sentence and a way to try again, never "deleted"', () => {
    // The endpoint is not there (a server one release behind the page): each of its three modules says the same.
    const state = (status: number) => ({ home: undefined, loading: false, error: { response: { status, data: {} } }, onRetry: () => {}, lang: 'en-GB' })
    const html = render(<><KpiStrip {...state(404)} days={30} onDays={() => {}} /><Momentum {...state(404)} /><Highlights {...state(404)} /></>, () => {})
    expect(html.match(/data-module-failed/g)).toHaveLength(3)
    expect(html.match(/This could not be loaded just now\./g)).toHaveLength(3)
    expect(html.match(/Try again/g)).toHaveLength(3)
    expect(html).not.toContain('deleted')
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('data-kpi=')
    // The period can still be chosen; the chart's views are not offered with nothing to view.
    expect(html).toMatch(/aria-pressed="true"[^>]*>30 days/)
    expect(html).toMatch(/class="[^"]*\bhidden\b[^"]*"><div role="tablist"/)
    // What a person can act on keeps its own sentence.
    const refused = render(<KpiStrip {...state(403)} days={30} onDays={() => {}} />, () => {})
    expect(refused).toContain('data-module-failed')
    expect(refused).not.toContain('This could not be loaded just now.')
    // While it loads, and once it is there, the views are offered.
    const loading = render(<Momentum {...state(404)} error={null} loading />, () => {})
    expect(loading).not.toMatch(/class="[^"]*\bhidden\b[^"]*"><div role="tablist"/)
  })

  it('offers adding a lead where no new lead came in', () => {
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], { ...today, leads: { ...today.leads, new: 0, new_list: [] } }))
    expect(html).toMatch(/No new leads today<\/p><button type="button"[^>]*>(<svg[\s\S]*?<\/svg>)?Add a lead<\/button>/)
  })

  it('shows the tabs with their counts, the chats waiting first, the new leads and the week', () => {
    const html = render(<TodayPage />, seeded)
    expect(html).toContain('Needs you now')
    expect(html).toMatch(/role="tab" id="crm-need-chats" aria-selected="true"/)
    expect(html).toContain('Chats waiting')
    expect(html).toContain('Follow-ups')
    expect(html).toContain('Your tasks')
    expect(html.indexOf('jan@example.test')).toBeLessThan(html.indexOf('Marta Ozola'))
    expect(html).toContain('href="/crm/inbox?c=12"')
    expect(html).toContain('Show all 3')
    expect(html).toContain('href="/crm?lead=50"')
    expect(html).toContain('45 %')
    expect(html).toContain('Team activity')
    expect(html).not.toContain('Finish setting up')
  })

  it('opens the tab the address names: follow-ups in their lead’s panel, Done as an icon with its name', () => {
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], today), boot(), '/crm?need=follow_ups')
    expect(html).toMatch(/id="crm-need-follow_ups" aria-selected="true"/)
    expect(html).toContain('href="/crm?need=follow_ups&amp;lead=41"')
    expect(html).toContain('aria-label="Mark “Bo Berg · Berg AB” done"')
    expect(html).toContain('title="Mark “Bo Berg · Berg AB” done"')
    expect(html.indexOf('Bo Berg')).toBeLessThan(html.indexOf('Ilze'))
  })

  it('lists your tasks as buttons that open the task, overdue first', () => {
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], today), boot(), '/crm?need=tasks')
    expect(html).toContain('data-task-open="7"')
    expect(html).toContain('aria-label="Open the task “Call the florist”"')
    expect(html.indexOf('Call the florist')).toBeLessThan(html.indexOf('Show the hall'))
    expect(html).toContain('14:30')
    expect(html).toContain('Mark “Show the hall” done')
  })

  it('shows the setup banner only while setup is incomplete', () => {
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], today), boot({ done: 2, total: 6, complete: false }))
    expect(html).toContain('Finish setting up HexaTech CRM')
    expect(html).toContain('2/6')
    expect(html).toContain('href="/crm/start"')
  })

  it('says all is clear when nothing waits, with no row of zeros', () => {
    const quiet: Today = {
      ...today,
      chats: { waiting: 0, open: 0, unassigned: 0, list: [] },
      leads: { ...today.leads, new: 0, new_list: [], overdue: 0, due_today: 0, follow_ups: [] },
      tasks: { due_today: 0, overdue: 0, list: [] },
      pipeline: { open_count: 0, open_value: 0 },
    }
    const html = render(<TodayPage />, qc => qc.setQueryData(['crm', 'today'], quiet))
    expect(html).toContain('Nobody is waiting')
    expect(html).toContain('No new leads today')
    expect(html).toContain('Quiet')
    expect(html).not.toMatch(/data-need="chats"[^>]*>[\s\S]{0,400}bg-a-st-pending/)
  })

  it('shows the team’s activity: who, what, about which lead, opening it', () => {
    const page = {
      data: [{ id: 1, type: 'call', direction: null, subject: 'Called about the plan', excerpt: null, duration_minutes: 5, occurred_at: '2026-11-07T08:00:00+00:00',
        by: { id: 3, name: 'Anna Berzina' }, lead: { id: 41, name: 'Bo Berg', company: null, status: 'New' }, contact: { id: 9, name: 'Bo Berg' }, conversation_id: null }],
      meta: { current_page: 1, last_page: 2, total: 9 },
    }
    const html = render(<TodayPage />, qc => {
      qc.setQueryData(['crm', 'today'], today)
      qc.setQueryData(['crm', 'activity'], { pages: [page], pageParams: [1] })
    })
    expect(html).toContain('Anna Berzina')
    expect(html).toContain('Bo Berg — Called about the plan')
    expect(html).toContain('href="/crm?lead=41"')
    expect(html).toContain('Show more')
  })
})

describe('Get started', () => {
  const progress: SetupProgress = {
    steps: [
      { key: 'widget', done: true }, { key: 'assistant', done: true }, { key: 'knowledge', done: false },
      { key: 'reply', done: false }, { key: 'pipeline', done: true }, { key: 'team', done: false },
    ],
    done: 3, total: 6, complete: false,
  }

  it('finds the next step and the share done', () => {
    expect(nextStep(progress.steps)?.key).toBe('knowledge')
    expect(nextStep(progress.steps.map(s => ({ ...s, done: true })))).toBeNull()
    expect(progressShare(3, 6)).toBe(50)
    expect(progressShare(0, 0)).toBe(0)
    expect(progressShare(7, 6)).toBe(100)
  })

  it('shows the checklist with its progress and each step’s action as a button', () => {
    const html = render(<StartPage />, qc => qc.setQueryData(['crm', 'start'], progress))
    expect(html).toContain('50 %')
    expect(html).toContain('3 of 6 done')
    expect(html).toContain('aria-valuenow="3"')
    expect(html).toContain('Next: Teach it your answers')
    expect(html).toContain('Up next')
    expect(html).toContain('href="/crm/assistant?tab=knowledge"')
    expect(html).toContain('Add answers')
    expect(html).toContain('Invite someone')
    expect(html).toContain('href="/account/team"')
    expect((html.match(/>Done</g) ?? []).length).toBe(3)
  })

  it('says when everything is set up', () => {
    const html = render(<StartPage />, qc => qc.setQueryData(['crm', 'start'], { ...progress, steps: progress.steps.map(s => ({ ...s, done: true })), done: 6, complete: true }))
    expect(html).toContain('Everything is set up')
    expect(html).toContain('Go to Today')
  })
})

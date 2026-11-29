import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TimeContext } from '../TimeProvider'
import type { Bootstrap, Task } from '../lib/types'
import { TaskTray } from '../plan/TaskTray'
import { TaskCard } from '../task/TaskCard'
import { DoneMark } from './DoneMark'
import { CircleDashed } from 'lucide-react'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key), i18n: { language: 'en-GB' } }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const boot = {
  venue: { timezone: 'Europe/Riga', today: '2026-11-04' },
  staff: { id: 3, key: 'u3', name: 'Anna Berzina', role: 'staff', can: { plan_team: true } },
  settings: { groups: [{ name: 'Housekeeping', icon: null, color: '#10b981' }], channels: [] },
} as unknown as Bootstrap

const task = (id: number, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, description: null, task_date: '2026-11-04', start_time: null, end_time: null, duration_minutes: 60, minutes: 60,
  status: 'todo', done: false, priority: 'Normal', priority_rank: 1, task_group: 'Housekeeping', task_category: null, assigned_to_user_id: 3,
  employee_name: 'Anna Berzina', owner: 'u3', subtasks: [], subtasks_done: 0, subtasks_total: 0, running: false, started_at: null,
  actual_minutes: null, recurring: false, pool_horizon: null, pool_due_date: null, overdue: false, updated_at: null, ...extra,
})

const render = (node: React.ReactElement) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <TimeContext.Provider value={{ data: boot, isLoading: false, isError: false, error: null, refetch: () => {} }}>{node}</TimeContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('how a finished task is marked', () => {
  it('draws an open ring that offers its tick, and a filled badge once done', () => {
    const open = renderToStaticMarkup(<DoneMark done={false} />)
    expect(open).toMatch(/^<span aria-hidden="true" class="time-tick-ring grid shrink-0 place-items-center rounded-full h-5 w-5">/)
    expect(open).not.toContain('data-done-mark')
    const done = renderToStaticMarkup(<DoneMark done />)
    expect(done).toMatch(/^<span aria-hidden="true" data-done-mark="" class="time-done-badge grid shrink-0 place-items-center rounded-full h-5 w-5 ">/)
    // The one finished a moment ago pops; a small one is for a short card or a chip.
    expect(renderToStaticMarkup(<DoneMark done fresh />)).toContain('time-pop')
    expect(renderToStaticMarkup(<DoneMark done small />)).toContain('h-4 w-4')
    expect(renderToStaticMarkup(<DoneMark done={false} fresh />)).not.toContain('time-pop')
  })

  it('shows a finished task in a list as a green row with its badge, its title whole and not struck through', () => {
    const open = render(<TaskCard task={task(1)} onOpen={() => {}} />)
    expect(open).toMatch(/<div data-task-row="1" class="[^"]*border-a-border bg-a-surface[^"]*">/)
    expect(open).toMatch(/<button type="button" data-tick="" aria-pressed="false" aria-label="Mark done" title="Mark done" class="time-tick [^"]*h-8 w-8[^"]*">.*?time-tick-ring/)
    const done = render(<TaskCard task={task(2, { done: true, status: 'done' })} onOpen={() => {}} />)
    expect(done).toMatch(/<div data-task-row="2" data-done="" class="[^"]*border-a-st-confirmed\/40 bg-a-st-confirmed\/8[^"]*">/)
    expect(done).toMatch(/aria-pressed="true" aria-label="Mark not done"[^>]*>.*?data-done-mark=""/)
    expect(done).toContain('<span class="line-clamp-2 break-words text-sm font-medium text-a-text">Task 2</span>')
    expect(done).not.toMatch(/line-through|opacity-70/)
  })

  it('marks a finished task among the chips with its badge', () => {
    const html = render(<TaskTray kind="untimed" title="Without a time" line="Drag one onto an hour." icon={CircleDashed} onOpen={() => {}}
      items={[{ task: task(1) }, { task: task(2, { done: true, status: 'done' }) }]} />)
    const open = /<li draggable="true" data-tray-task="1"[^>]*>(.*?)<\/li>/.exec(html)?.[1] ?? ''
    const done = /<li draggable="true" data-tray-task="2" data-done=""[^>]*>(.*?)<\/li>/.exec(html)?.[1] ?? ''
    expect(open).not.toContain('data-done-mark')
    expect(done).toContain('data-done-mark')
    expect(html).not.toContain('line-through')
  })
})

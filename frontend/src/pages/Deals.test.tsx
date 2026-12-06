import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../i18n'
import { Deals } from './Deals'
import { adminDealsQuery } from './dealsAdmin'

vi.mock('../lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => {})), patch: vi.fn(), post: vi.fn() } }))

const clients: QueryClient[] = []
const guest = (id: number, name: string) => ({ id, full_name: name, email: `${name.split(' ')[0].toLowerCase()}@example.test`, phone: null, company: null })
const row = (id: number, name: string, patch: Record<string, unknown> = {}) => ({
  id, guest_id: id, guest: guest(id, name), status: 'Confirmed', fulfillment_stage: 'design_needed', payment_status: 'pending',
  paid_amount: null, total_value: '500', next_task_type: null, next_task_due: null, next_task_completed: null,
  created_at: '2026-11-01T10:00:00Z', ...patch,
})

function render(address: string, view: Parameters<typeof adminDealsQuery>[0], rows: unknown[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  clients.push(client)
  client.setQueryData(['deals', adminDealsQuery(view, 1, 'due_date', '')], { data: rows, last_page: 1, total: rows.length })
  client.setQueryData(['deals-kpis'], { total: 12, closed: { count: 3 }, cancelled: { count: 1 }, design_needed: { count: 4, value: 0 } })
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[address]}><Deals /></MemoryRouter>
    </QueryClientProvider>,
  )
}
afterEach(() => clients.splice(0).forEach(client => client.clear()))

describe('the full admin Deals page', () => {
  it('opens on the active deals, with the Active / Closed switch and its counts', () => {
    const html = render('/deals', 'active', [row(1, 'Anna Berg', { next_task_type: 'call', next_task_due: '2020-01-01' }), row(2, 'Ben Holt')])
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?Active.*?12/)
    expect(html).toContain('Closed')
    expect(html).toContain('>3<')
    expect(html).toContain('All active')
    expect(html).toContain('Preparation')
    expect(html).not.toContain('All closed')
    // A deal with no next step offers a task; one with a step shows it, late in red.
    expect(html).toContain('Add a task')
    expect(html).toContain('Overdue')
    expect(html).toContain('More for the deal with Ben Holt')
    expect(html).not.toContain('>Import<')
  })

  it('shows completed, cancelled and lost deals under Closed, a cancelled amount struck through', () => {
    const html = render('/deals?view=closed', 'closed', [
      row(3, 'Cara Diaz', { fulfillment_stage: 'cancelled' }),
      row(4, 'Dan Erik', { fulfillment_stage: 'completed', payment_status: 'paid' }),
      row(5, 'Eva Fox', { status: 'Lost' }),
    ])
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?Closed/)
    expect(html).toContain('All closed')
    expect(html).toContain('Cancelled')
    expect(html).toContain('Completed')
    expect(html).toContain('Lead lost')
    expect(html).toContain('line-through')
    expect(html).not.toContain('All active')
  })

  it('says what is empty in each view', () => {
    expect(render('/deals', 'active', [])).toContain('No active deals')
    expect(render('/deals?view=closed', 'closed', [])).toContain('Nothing closed yet')
    expect(render('/deals?view=cancelled', 'cancelled', [])).toContain('Show every closed deal')
  })
})

import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CrmContext } from '../CrmProvider'
import type { Bootstrap } from '../lib/types'
import type { LeadRow } from '../leads/leadTypes'
import { dealsQuery } from './dealLogic'
import { DealsPage } from './DealsPage'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const boot: Bootstrap = {
  name: 'HexaTech CRM',
  organization: { id: 7, name: 'Villa Riga', industry: 'hotel' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-11-07', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 3, name: 'Anna', role: 'staff', can: { manage_bot: false, manage_widget: false, manage_pipelines: false, manage_canned: false, manage_team: false, delete_records: true } },
  widget: null,
  counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 },
  setup: { done: 6, total: 6, complete: true },
}
const lead = (id: number, name: string, value: string | null, extra: Partial<LeadRow> = {}): LeadRow => ({
  id, guest_id: id, pipeline_id: null, pipeline_stage_id: null, status: 'Confirmed', priority: null, source: null, total_value: value, assigned_to: 'Anna',
  next_task_type: null, next_task_due: null, next_task_notes: null, next_task_completed: false, created_at: null, guest: { id, full_name: name }, ...extra,
})
const fig = (count: number, value: number) => ({ count, value: 99999, valuation: {
  amount: String(value), currency: 'EUR', rate_date: '2026-11-06', converted: true, missing_currency: 1, missing_rate: 0,
  groups: [{ currency: 'GBP', amount: '100', included: true, count: 1 }],
} })

function render(at: string, seed: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  seed(qc)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <CrmContext.Provider value={{ data: boot, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <Routes><Route path="/crm/deals" element={<DealsPage />} /></Routes>
        </CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Deals', () => {
  it('opens on the active deals, with Closed one press away; a row adds a task and has its menu (owner 2026-12-06)', () => {
    const html = render('/crm/deals', qc => {
      qc.setQueryData(['crm', 'deals', 'kpis'], { total: 4, closed: { count: 6 }, cancelled: { count: 2 }, awaiting_payment: fig(1, 100), design_needed: fig(0, 0), in_production: fig(0, 0), ready_to_ship: fig(0, 0), completed_month: fig(0, 0) })
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('active', 1, 'due_date', { q: '', payment: '', owner: '' })], {
        data: [{ ...lead(5, 'Ada Lovelace', '900'), fulfillment_stage: 'design_needed', payment_status: null, paid_amount: null }],
        current_page: 1, last_page: 1, total: 1,
      })
    })
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?Active<span[^>]*>4<\/span>/)
    expect(html).toMatch(/aria-pressed="false"[^>]*>.*?Closed<span[^>]*>6<\/span>/)
    expect(html).toContain('All active')
    // The active view's pills are the working steps; nothing closed is among them.
    expect(html).not.toContain('>Cancelled<')
    expect(html).toContain('aria-label="More for the deal with Ada Lovelace"')
    expect(html).toContain('>Add a task<')
  })

  it('lists the closed deals apart, each saying how it ended, a cancelled one without its progress', () => {
    const html = render('/crm/deals?filter=closed', qc => {
      qc.setQueryData(['crm', 'deals', 'kpis'], { total: 4, closed: { count: 2 }, cancelled: { count: 1 }, completed: fig(1, 0), awaiting_payment: fig(0, 0), design_needed: fig(0, 0), in_production: fig(0, 0), ready_to_ship: fig(0, 0), completed_month: fig(0, 0) })
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('closed', 1, 'due_date', { q: '', payment: '', owner: '' })], {
        data: [
          { ...lead(6, 'Charles Babbage', '400'), fulfillment_stage: 'cancelled', payment_status: null, paid_amount: null },
          { ...lead(7, 'Mary Somerville', '700'), fulfillment_stage: 'completed', payment_status: 'paid', paid_amount: '700' },
          { ...lead(8, 'Grace Hopper', '300', { status: 'Lost' }), fulfillment_stage: 'in_production', payment_status: null, paid_amount: null },
        ],
        current_page: 1, last_page: 1, total: 3,
      })
    })
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?Closed/)
    for (const text of ['All closed', 'The step of Charles Babbage: Cancelled', 'The step of Mary Somerville: Completed', 'Lead lost']) expect(html).toContain(text)
    // A cancelled deal's value is struck through and draws no progress bar; the completed one has its five of five.
    expect(html).toContain('line-through')
    expect(html).toContain('5 of 5 steps done')
    // (Each row is drawn twice: the wide table and the phone's card.)
    expect(html.match(/steps done/g)).toHaveLength(2)
  })

  it('shows the won deals with their step in one compact control and their payment; a deal opens on its Deal tab', () => {
    const html = render('/crm/deals', qc => {
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('active', 1, 'due_date', { q: '', payment: '', owner: '' })], {
        data: [{ ...lead(5, 'Ada Lovelace', '900'), fulfillment_stage: 'in_production', payment_status: 'partial', paid_amount: '300' }],
        current_page: 1, last_page: 1, total: 1,
      })
    })
    expect(html.match(/aria-label="Choose Ada Lovelace"/g)).toHaveLength(2)
    expect(html.match(/aria-label="Select this page"/g)).toHaveLength(2)
    expect(html).toContain('Ada Lovelace')
    expect(html).toContain('The step of Ada Lovelace: In progress')
    expect(html).toContain('3 of 5 steps done')
    expect(html).toContain('Partly paid')
    expect(html).toContain('€600 still to pay')
    // Round 5: the deal opens in its lead's panel on the Deal tab, over the list; the row's "Show more" is gone.
    expect(html).toContain('href="/crm/deals?lead=5&amp;rtab=deal"')
    expect(html).not.toContain('Show more about')
    expect(html).toContain('<option value="design_sent">Review</option>')
    // Owner 2026-12-06: a finished deal is not among the active view's pills.
    expect(html).not.toContain('<option value="completed">')
  })

  it('uses the configured step label and column visibility on desktop and phone', () => {
    const stage = 'step_1234567890abcdef'
    const html = render('/crm/deals', qc => {
      qc.setQueryData(['crm', 'leads', 'settings'], { deal_steps: [{ key: stage, label: 'Inspect artwork' }], deal_fields: { list: { amount: false, owner: false, payment: false } } })
      qc.setQueryData(['crm', 'leads', 'deal-custom-fields'], [{ id: 2, key: 'proof', label: 'Proof number', type: 'text', is_active: true, show_in_list: true, sort_order: 0 }])
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('active', 1)], {
        data: [{ ...lead(5, 'Ada Lovelace', '9999'), fulfillment_stage: stage, deal_custom_data: { proof: 'PF-123' } }], current_page: 1, last_page: 1, total: 1,
      })
    })
    expect(html.match(/The step of Ada Lovelace: Inspect artwork/g)).toHaveLength(2)
    expect(html.match(/PF-123/g)).toHaveLength(2)
    expect(html).not.toContain('Change the payment for Ada')
    expect(html).not.toContain('9,999')
  })

  it('shows at most four figures that hold something, the step pills with exact counts and the toolbar\'s tools', () => {
    const html = render('/crm/deals?filter=design_needed', qc => {
      qc.setQueryData(['crm', 'deals', 'kpis'], { total: 9, awaiting_payment: fig(4, 3200), design_needed: fig(2, 800), in_production: fig(3, 1500), ready_to_ship: fig(1, 300), completed_month: fig(5, 4100) })
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('design_needed', 1, 'due_date', { q: '', payment: '', owner: '' })], { data: [], current_page: 1, last_page: 1, total: 0 })
    })
    for (const text of ['Deals in progress', 'Not paid in full', '€3,200', '1 excluded', 'href="/crm/deals?filter=active"', 'href="/crm/deals?filter=unpaid"', 'href="/crm/deals?filter=completed_month"', 'Completed this month', 'href="/crm/deals?filter=ready_to_ship"']) expect(html).toContain(text)
    expect(html).not.toContain('99,999')
    expect(html).toMatch(/Preparation<span[^>]*>2<\/span>/)
    for (const tool of ['aria-label="Filters"', 'aria-label="Export"', 'aria-label="Columns"', 'aria-label="Sort"']) expect(html).toContain(tool)
    expect(html).toContain('No deal here')
    expect(html).toContain('Show every active deal')
  })

  it('shows no row of zeros first', () => {
    const html = render('/crm/deals', qc => {
      qc.setQueryData(['crm', 'deals', 'kpis'], { total: 0, awaiting_payment: fig(0, 0), design_needed: fig(0, 0), in_production: fig(0, 0), ready_to_ship: fig(0, 0), completed_month: fig(0, 0) })
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('active', 1, 'due_date', { q: '', payment: '', owner: '' })], { data: [], current_page: 1, last_page: 1, total: 0 })
    })
    expect(html).not.toContain('Deals in progress')
    expect(html).toContain('No active deals')
  })

  it('adds a deal by hand or from a pasted message, for every staff member (owner 2026-11-08)', () => {
    const html = render('/crm/deals', qc => {
      qc.setQueryData(['crm', 'deals', 'list', dealsQuery('active', 1, 'due_date', { q: '', payment: '', owner: '' })], { data: [], current_page: 1, last_page: 1, total: 0 })
    })
    expect(html).toContain('>Add a deal<')
    expect(html).toContain('From a message')
    expect(html).toContain('crm-ai-soft')
  })
})

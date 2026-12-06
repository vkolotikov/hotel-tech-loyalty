import { describe, expect, it } from 'vitest'
import type { DealRow } from '../crm/deals/dealLogic'
import { adminDealsQuery, adminExportQuery, dealMenu, dueWord, hasOpenStep, scopeOf, scopePills, viewOf, withView } from './dealsAdmin'

const deal = (patch: Partial<DealRow> = {}): DealRow => ({
  id: 7, guest_id: 3, status: 'Confirmed', fulfillment_stage: 'design_needed', payment_status: 'pending', paid_amount: null,
  total_value: '500', next_task_type: null, next_task_due: null, next_task_notes: null, next_task_completed: null,
  ...patch,
} as DealRow)

describe('the full admin Deals page', () => {
  it('opens on the active deals, from no view, an old "all" or anything unknown', () => {
    expect(viewOf(null)).toBe('active')
    expect(viewOf('all')).toBe('active')
    expect(viewOf('nonsense')).toBe('active')
    expect(viewOf('overdue')).toBe('overdue')
    expect(viewOf('cancelled')).toBe('cancelled')
    expect(scopeOf(viewOf('completed'))).toBe('closed')
  })

  it('keeps the hub\'s tab in the address and leaves "active" out', () => {
    const sp = new URLSearchParams('tab=list&view=overdue')
    expect(withView(sp, 'active').toString()).toBe('tab=list')
    expect(withView(sp, 'closed').toString()).toBe('tab=list&view=closed')
  })

  it('shows each view\'s pills', () => {
    expect(scopePills('active', 'active')).toEqual(['active', 'payment_pending', 'design_needed', 'design_sent', 'in_production', 'ready_to_ship', 'overdue', 'high_value'])
    expect(scopePills('closed', 'closed')).toEqual(['closed', 'completed', 'cancelled'])
  })

  it('asks for active deals only, a working step among them, ten a page', () => {
    expect(adminDealsQuery('active', 1, 'due_date', '')).toEqual({ page: 1, per_page: 10, sort: 'due_date', focus: 'active' })
    expect(adminDealsQuery('design_needed', 2, 'amount', ' Anna ')).toEqual({ page: 2, per_page: 10, sort: 'amount', stage: 'design_needed', focus: 'active', search: 'Anna' })
    expect(adminDealsQuery('cancelled', 1, 'created', '')).toMatchObject({ focus: 'cancelled' })
    expect(adminDealsQuery('completed', 1, 'created', '')).toMatchObject({ stage: 'completed' })
  })

  it('exports the deals as listed, not every confirmed lead', () => {
    expect(adminExportQuery('closed', 'due_date', '')).toEqual({ list: 'deals', sort: 'due_date', focus: 'closed' })
  })

  it('reads a due day on the calendar, never as an instant', () => {
    expect(dueWord('2026-12-05', '2026-12-06')).toEqual({ kind: 'overdue' })
    expect(dueWord('2026-12-06', '2026-12-06')).toEqual({ kind: 'today' })
    expect(dueWord('2026-12-07T00:00:00.000000Z', '2026-12-06')).toEqual({ kind: 'tomorrow' })
    expect(dueWord('2027-01-05', '2026-12-06')).toEqual({ kind: 'in_days', days: 30 })
    expect(dueWord(null, '2026-12-06')).toBeNull()
  })

  it('knows a next step still to do', () => {
    expect(hasOpenStep(deal({ next_task_type: 'call' }))).toBe(true)
    expect(hasOpenStep(deal({ next_task_type: 'call', next_task_completed: true }))).toBe(false)
    expect(hasOpenStep(deal())).toBe(false)
  })

  it('offers what the deal allows in its menu', () => {
    expect(dealMenu(deal({ next_task_type: 'call' }))).toEqual(['open', 'task', 'done', '-', 'next', 'complete', 'paid', '-', 'customer', '-', 'cancel'])
    expect(dealMenu(deal({ fulfillment_stage: 'cancelled', guest_id: null }))).toEqual(['open', 'task', '-', 'reopen'])
    expect(dealMenu(deal({ fulfillment_stage: 'completed', payment_status: 'paid' }))).toEqual(['open', 'task', '-', 'customer', '-', 'reopen'])
    expect(dealMenu(deal({ status: 'Lost' }))).toEqual(['open', 'task', '-', 'customer'])
    expect(dealMenu(deal({ fulfillment_stage: 'ready_to_ship' }))).toEqual(['open', 'task', '-', 'complete', 'paid', '-', 'customer', '-', 'cancel'])
  })
})

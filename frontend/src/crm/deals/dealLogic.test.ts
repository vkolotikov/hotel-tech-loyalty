import { describe, expect, it } from 'vitest'
import {
  cancelBody, dealActions, dealColumns, dealFilterCount, dealItem, dealsExportQuery, dealsQuery, dealState, filterCount, fulfilmentProgress,
  NO_DEAL_VIEW, nextFulfilment, paidInFullBody, paymentBody, readDealView, scopeOf, scopePills, stillOwed, withDealView, writeDealView, type DealKpis,
} from './dealLogic'

const fig = (count: number, value = 0) => ({ count, value })
const KPIS: DealKpis = { awaiting_payment: fig(4, 900), design_needed: fig(2), in_production: fig(3), ready_to_ship: fig(1), completed_month: fig(5) }

describe('won deals (round 1, moved from the Pipeline)', () => {
  it('asks GET deals as the full admin\'s filters do', () => {
    expect(dealsQuery('active', 1)).toEqual({ page: 1, per_page: 20, sort: 'due_date', focus: 'active' })
    // A working step is asked of the active deals only (a lead marked lost keeps the step it reached).
    expect(dealsQuery('design_needed', 2, 'amount')).toEqual({ page: 2, per_page: 20, sort: 'amount', stage: 'design_needed', focus: 'active' })
    expect(dealsQuery('completed', 1)).toEqual({ page: 1, per_page: 20, sort: 'due_date', stage: 'completed' })
    expect(dealsQuery('cancelled', 1)).toMatchObject({ focus: 'cancelled' })
    expect(dealsQuery('closed', 1)).toMatchObject({ focus: 'closed' })
    expect(dealsQuery('high_value', 1)).toMatchObject({ focus: 'high_value' })
  })

  it('walks the fulfilment steps in order', () => {
    expect(nextFulfilment(null)).toBe('payment_pending')
    expect(nextFulfilment('in_production')).toBe('ready_to_ship')
    expect(nextFulfilment('completed')).toBeNull()
    expect(nextFulfilment('cancelled')).toBeNull()
    expect(fulfilmentProgress(null)).toEqual({ done: 0, total: 5 })
    expect(fulfilmentProgress('design_sent')).toEqual({ done: 2, total: 5 })
    expect(fulfilmentProgress('completed')).toEqual({ done: 5, total: 5 })
  })

  it('sends a payment state with an amount of zero or more', () => {
    expect(paymentBody('partial', '120,5')).toEqual({ payment_status: 'partial', paid_amount: 120.5 })
    expect(paymentBody('paid', '')).toEqual({ payment_status: 'paid' })
    expect(paymentBody('paid', '-1')).toBeNull()
    expect(paymentBody('nope', '1')).toBeNull()
  })

  it('says what is still owed, never below zero', () => {
    expect(stillOwed('1000.00', '250')).toBe(750)
    expect(stillOwed(100, 150)).toBe(0)
    expect(stillOwed(null, 10)).toBeNull()
  })
})

describe('the Deals page (round 2)', () => {
  it('reads its view from the address, and round 1\'s Pipeline addresses too', () => {
    expect(readDealView(new URLSearchParams(''))).toEqual(NO_DEAL_VIEW)
    expect(readDealView(new URLSearchParams('filter=ready_to_ship&sort=amount&page=2&q=ada&payment=partial&owner=Anna')))
      .toEqual({ filter: 'ready_to_ship', sort: 'amount', page: 2, q: 'ada', payment: 'partial', owner: 'Anna' })
    expect(readDealView(new URLSearchParams('deal=overdue&dsort=created&dpage=3'))).toMatchObject({ filter: 'overdue', sort: 'created', page: 3 })
    expect(readDealView(new URLSearchParams('filter=nope&sort=x&payment=gold'))).toMatchObject({ filter: 'active', sort: 'due_date', payment: '' })
    // Owner 2026-12-06: the page opens on the active deals; an old link to every deal opens there too.
    expect(readDealView(new URLSearchParams('filter=all')).filter).toBe('active')
    expect(readDealView(new URLSearchParams('filter=cancelled')).filter).toBe('cancelled')
  })

  it('writes only what differs from the defaults, and forgets the old Pipeline keys', () => {
    const sp = writeDealView({ ...NO_DEAL_VIEW, filter: 'overdue', q: ' ada ' }, new URLSearchParams('deal=all&keep=1'))
    expect(sp.toString()).toBe('keep=1&filter=overdue&q=ada')
    expect(writeDealView(NO_DEAL_VIEW).toString()).toBe('')
  })

  it('goes back to the first page when a filter changes', () => {
    expect(withDealView({ ...NO_DEAL_VIEW, page: 4 }, { payment: 'paid' }).page).toBe(1)
    expect(withDealView({ ...NO_DEAL_VIEW, page: 4 }, { page: 5 }).page).toBe(5)
  })

  it('asks for the Ready step, the search, the payment and the owner when they are set', () => {
    expect(dealsQuery('ready_to_ship', 1, 'due_date', { q: ' ada ', payment: 'partial', owner: 'Anna' }))
      .toEqual({ page: 1, per_page: 20, sort: 'due_date', stage: 'ready_to_ship', focus: 'active', search: 'ada', payment: 'partial', owner: 'Anna' })
    expect(dealsQuery('active', 1, 'due_date', { q: ' ' })).not.toHaveProperty('search')
    // Round 5: the export itself (a workbook by default, CSV on request), the search and the owner kept.
    expect(dealsExportQuery({ ...NO_DEAL_VIEW, q: 'ada' })).toEqual({ list: 'deals', search: 'ada', sort: 'due_date', focus: 'active' })
    expect(dealsExportQuery({ ...NO_DEAL_VIEW, filter: 'design_sent', payment: 'partial', sort: 'amount', owner: 'Anna' }, 'csv')).toEqual({ list: 'deals', stage: 'design_sent', focus: 'active', payment: 'partial', sort: 'amount', format: 'csv', owner: 'Anna' })
    expect(dealFilterCount({ ...NO_DEAL_VIEW, q: 'x', owner: 'Anna' })).toBe(2)
  })

  it('counts a filter pill only where the server\'s figure counts exactly that list', () => {
    expect(filterCount('design_needed', KPIS)).toBe(2)
    expect(filterCount('ready_to_ship', KPIS)).toBe(1)
    // `awaiting_payment` counts unpaid deals, the filter lists the fulfilment step: an older server's figures give no
    // count rather than a wrong one; the step's own `payment_pending` (2026-11-08) is its count.
    expect(filterCount('payment_pending', KPIS)).toBeUndefined()
    expect(filterCount('payment_pending', { ...KPIS, payment_pending: fig(3) })).toBe(3)
    expect(filterCount('overdue', KPIS)).toBeUndefined()
    expect(filterCount('closed', { ...KPIS, closed: { count: 7 } })).toBe(7)
    expect(filterCount('cancelled', { ...KPIS, cancelled: { count: 2 } })).toBe(2)
    expect(filterCount('cancelled', KPIS)).toBeUndefined()
    expect(filterCount('design_needed', undefined)).toBeUndefined()
  })

  it('uses the configured order for moving, reopening and progress', () => {
    const working = ['design_needed', 'step_1234567890abcdef', 'payment_pending'] as const
    expect(nextFulfilment(null, working)).toBe('design_needed')
    expect(nextFulfilment(working[0], working)).toBe(working[1])
    expect(fulfilmentProgress(working[1], working)).toEqual({ done: 1, total: 3 })
    expect(scopePills('active', 'active', working)).toContain(working[1])
    expect(dealsQuery(working[1], 1)).toMatchObject({ focus: 'active', stage: working[1] })
  })

  it('keeps hidden steps and direction on reload and in exports', () => {
    const view = readDealView(new URLSearchParams('filter=step_1234567890abcdef&sort=amount&direction=asc&hidden_steps=unstarted,design_sent'))
    expect(readDealView(writeDealView(view))).toEqual(view)
    expect(dealsExportQuery(view)).toMatchObject({ stage: 'step_1234567890abcdef', direction: 'asc', hidden_steps: 'unstarted,design_sent' })
    expect(dealsExportQuery({ ...view, filter: 'closed' })).not.toHaveProperty('hidden_steps')
  })

  it('marks a deal paid in full with its whole value', () => {
    expect(paidInFullBody('1250.00')).toEqual({ payment_status: 'paid', paid_amount: 1250 })
    expect(paidInFullBody(null)).toEqual({ payment_status: 'paid' })
  })

  it('names what a deal is for and keeps the organisation\'s columns', () => {
    expect(dealItem({ room_type_requested: null, inquiry_type: 'Wedding', event_name: 'Ada & Charles' })).toBe('Wedding')
    expect(dealItem({ room_type_requested: null, inquiry_type: null, event_name: null })).toBeNull()
    expect(dealColumns(undefined)).toMatchObject({ amount: true, owner: true })
    expect(dealColumns({ deal_fields: '{"list":{"owner":false}}' })).toMatchObject({ owner: false, payment: true })
  })
})

describe('active and closed deals (owner 2026-12-06)', () => {
  const deal = (stage: string | null, extra: Record<string, unknown> = {}) => ({ fulfillment_stage: stage, status: 'Confirmed', payment_status: null, total_value: '500', ...extra })

  it('reads a deal as active, completed or cancelled; a lead marked lost after its win is cancelled', () => {
    expect(dealState(deal('in_production'))).toBe('active')
    expect(dealState(deal(null))).toBe('active')
    expect(dealState(deal('completed'))).toBe('completed')
    expect(dealState(deal('cancelled'))).toBe('cancelled')
    expect(dealState(deal('design_needed', { status: 'Lost' }))).toBe('cancelled')
  })

  it('splits the page into its two views, each with its pills', () => {
    expect(scopeOf('active')).toBe('active')
    expect(scopeOf('ready_to_ship')).toBe('active')
    expect(scopeOf('unpaid')).toBe('active')
    for (const filter of ['closed', 'completed', 'cancelled', 'completed_month'] as const) expect(scopeOf(filter)).toBe('closed')
    expect(scopePills('active', 'active')).toEqual(['active', 'payment_pending', 'design_needed', 'design_sent', 'in_production', 'ready_to_ship', 'overdue', 'high_value'])
    expect(scopePills('active', 'unpaid')).toContain('unpaid')
    expect(scopePills('closed', 'closed')).toEqual(['closed', 'completed', 'cancelled'])
    expect(scopePills('closed', 'completed_month')).toEqual(['closed', 'completed', 'cancelled', 'completed_month'])
    // No step pill says "completed" among the active ones, and nothing closed among them.
    expect(scopePills('active', 'active')).not.toContain('completed')
  })

  it('offers what a deal allows: work while active, open again once closed, never a lost lead\'s steps', () => {
    expect(dealActions(deal('design_sent'))).toEqual({ next: 'in_production', complete: true, cancel: true, reopen: false, paidInFull: true, steps: true })
    // Ready moves on by Completed itself, not a second "Move on".
    expect(dealActions(deal('ready_to_ship')).next).toBeNull()
    expect(dealActions(deal('completed', { payment_status: 'paid' }))).toEqual({ next: null, complete: false, cancel: false, reopen: true, paidInFull: false, steps: true })
    expect(dealActions(deal('cancelled'))).toMatchObject({ next: null, complete: false, cancel: false, reopen: true, paidInFull: false })
    expect(dealActions(deal('in_production', { status: 'Lost' }))).toMatchObject({ cancel: false, reopen: false, steps: false })
    expect(dealActions(deal('in_production', { total_value: null })).paidInFull).toBe(false)
  })

  it('cancels with the reason when one is written', () => {
    expect(cancelBody('  ')).toEqual({ stage: 'cancelled' })
    expect(cancelBody(' Went elsewhere ')).toEqual({ stage: 'cancelled', note: 'Went elsewhere' })
    expect(cancelBody('x'.repeat(1200)).note).toHaveLength(1000)
  })
})

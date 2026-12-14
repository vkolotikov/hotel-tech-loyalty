import { amount, formatParam, type ExportFormat } from '../leads/leadLogic'
import { columnsOf } from '../leads/listLogic'
import type { OpenLeadValue } from '../lib/types'
import type { LeadRow } from '../leads/leadTypes'

/**
 * Deals (the main platform's Deals & fulfilment, round 2): a deal is a won lead (DealController: a fulfilment step, the
 * status `Confirmed` or a won stage), walked through its fulfilment steps and its payment. These are the page's
 * decisions as pure functions: what `GET deals` is asked, the steps in order, what a payment change sends, what is still
 * owed and which columns show. The figures are the server's (`deals/kpis`).
 */

/** A row of `GET deals`: the lead with its fulfilment and payment (its `status` "Lost" once marked lost after the win). */
export interface DealRow extends LeadRow {
  fulfillment_stage: string | null
  payment_status: string | null
  paid_amount: string | number | null
  fulfillment_started_at?: string | null
  fulfillment_completed_at?: string | null
  inquiry_type?: string | null
  event_name?: string | null
  property?: { id: number; name: string } | null
}

export interface StageFigure { count: number; value: number; valuation?: OpenLeadValue }

/** `GET deals/kpis` (DealController::kpis); `total` is the deals not yet completed. */
export interface DealKpis {
  step_counts?: Record<string, number>
  total?: number
  /** Deals not paid in full, whatever their step (the "Not paid in full" tile). */
  awaiting_payment: StageFigure
  /** The step "Awaiting payment" itself, what its pill lists (since 2026-11-08; absent from an older server). */
  payment_pending?: StageFigure
  design_needed: StageFigure
  design_sent?: StageFigure
  completed?: StageFigure
  in_production: StageFigure
  ready_to_ship: StageFigure
  completed_month: StageFigure
  /** Since 2026-12-06: the deals that are over (completed, cancelled, or the lead marked lost) and those called off. */
  closed?: { count: number }
  cancelled?: { count: number }
}

/** The steps a deal is walked through, in order, completed last. */
export const FULFILMENT = ['payment_pending', 'design_needed', 'design_sent', 'in_production', 'ready_to_ship', 'completed'] as const
type BuiltinStep = (typeof FULFILMENT)[number]
export type WorkingStep = Exclude<BuiltinStep, 'completed'> | `step_${string}`
export interface StepDefinition { key: WorkingStep; label: string | null }
export type Fulfilment = WorkingStep | 'completed'
export const isCustomStep = (s: string): s is `step_${string}` => /^step_[a-f0-9]{16}$/.test(s)
/** The steps of a deal still being worked on (every step before completed). */
export const WORKING = FULFILMENT.slice(0, -1) as readonly WorkingStep[]
/** The step of a deal called off after the win (owner 2026-12-06); no step comes after it. */
export const CANCELLED = 'cancelled'

export function workflowOf(value: unknown): StepDefinition[] {
  return Array.isArray(value) && value.length && value.every(s => s && typeof s.key === 'string' &&
    ((WORKING as readonly string[]).includes(s.key) || isCustomStep(s.key)) && (s.label === null || typeof s.label === 'string'))
    ? value : WORKING.map(key => ({ key, label: null }))
}

export const PAYMENTS = ['pending', 'invoice_sent', 'partial', 'paid', 'refunded'] as const
export type Payment = (typeof PAYMENTS)[number]

/**
 * The quick filters. Owner 2026-12-06 ("when deal canceled or finished, dont show it in main screen, in main screen lets
 * focus only on active deals"): the page opens on the active deals, its pills are the working steps; what is over is the
 * Closed view — completed, cancelled (the step, or the lead marked lost after the win), and completed this month.
 */
export const DEAL_FILTERS = ['active', ...WORKING, 'overdue', 'high_value', 'unpaid', 'closed', 'completed', 'cancelled', 'completed_month'] as const
export type DealFilter = (typeof DEAL_FILTERS)[number]

/** The two views of the page: what is being worked on, and what is over. */
export type DealScope = 'active' | 'closed'
const CLOSED_FILTERS: readonly DealFilter[] = ['closed', 'completed', 'cancelled', 'completed_month']
export const scopeOf = (filter: DealFilter): DealScope => (CLOSED_FILTERS.includes(filter) ? 'closed' : 'active')
/** Each view's pills; the tiles' own filters (unpaid, completed this month) show as a pill only while chosen. */
export function scopePills(scope: DealScope, current: DealFilter, working: readonly WorkingStep[] = WORKING): DealFilter[] {
  const pills: DealFilter[] = scope === 'active' ? ['active', ...working, 'overdue', 'high_value'] : ['closed', 'completed', 'cancelled']
  return pills.includes(current) || scopeOf(current) !== scope ? pills : [...pills, current]
}

export const DEAL_SORTS = ['due_date', 'amount', 'created', 'name', 'owner'] as const
export type DealSort = (typeof DEAL_SORTS)[number]

export interface DealView {
  filter: DealFilter
  sort: DealSort
  direction?: 'asc' | 'desc'
  hiddenSteps?: string[]
  page: number
  q: string
  /** A payment state (`?payment=`), or '' for any. */
  payment: string
  /** An owner's name, or '' for anyone. */
  owner: string
}

export const NO_DEAL_VIEW: DealView = { filter: 'active', sort: 'due_date', page: 1, q: '', payment: '', owner: '' }

export const sortDirection = (view: Pick<DealView, 'sort' | 'direction'>) => view.direction ?? (view.sort === 'amount' || view.sort === 'created' ? 'desc' : 'asc')

const read = (sp: URLSearchParams, key: string): string => sp.get(key) ?? ''

export const isFulfilment = (v: string | null | undefined): v is Fulfilment => (FULFILMENT as readonly string[]).includes(v ?? '')
export const isPayment = (v: string | null | undefined): v is Payment => (PAYMENTS as readonly string[]).includes(v ?? '')

/** The view an address holds; round 1's Pipeline addresses (`?deal=`, `?dsort=`, `?dpage=`) still read. */
export function readDealView(sp: URLSearchParams): DealView {
  const filter = read(sp, 'filter') || read(sp, 'deal')
  const sort = read(sp, 'sort') || read(sp, 'dsort')
  const page = Number(read(sp, 'page') || read(sp, 'dpage'))
  const hidden = [...new Set(read(sp, 'hidden_steps').split(',').filter(s => s === 'unstarted' || (WORKING as readonly string[]).includes(s) || isCustomStep(s)))]
  return {
    ...(hidden.length ? { hiddenSteps: hidden } : {}),
    // Before 2026-12-06 the page opened on every deal (`all`); it opens on the active ones now.
    filter: (isCustomStep(filter) || (DEAL_FILTERS as readonly string[]).includes(filter)) ? (filter as DealFilter) : 'active',
    sort: (DEAL_SORTS as readonly string[]).includes(sort) ? (sort as DealSort) : 'due_date',
    ...(sp.get('direction') === 'asc' || sp.get('direction') === 'desc' ? { direction: sp.get('direction') as 'asc' | 'desc' } : {}),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    q: read(sp, 'q'),
    payment: isPayment(read(sp, 'payment')) ? read(sp, 'payment') : '',
    owner: read(sp, 'owner'),
  }
}

/** The address for a view; defaults are left out. */
export function writeDealView(view: DealView, current: URLSearchParams = new URLSearchParams()): URLSearchParams {
  const next = new URLSearchParams(current)
  for (const key of ['deal', 'dsort', 'dpage']) next.delete(key)
  const set = (key: string, value: string) => { if (value) next.set(key, value); else next.delete(key) }
  set('filter', view.filter === 'active' ? '' : view.filter)
  set('sort', view.sort === 'due_date' ? '' : view.sort)
  set('hidden_steps', view.hiddenSteps?.join(',') ?? '')
  set('direction', view.direction ?? '')
  set('page', view.page > 1 ? String(view.page) : '')
  set('q', view.q.trim())
  set('payment', view.payment)
  set('owner', view.owner)
  return next
}

/** A change to the view starts again from the first page, unless it is the page that changes. */
export function withDealView(view: DealView, patch: Partial<DealView>): DealView {
  return { ...view, ...patch, page: 'page' in patch ? (patch.page ?? 1) : 1 }
}

/** `GET deals` for a filter, a page and a sort (round 1's call), and the search, payment and owner when set. */
export function dealsQuery(filter: DealFilter, page: number, sort: DealSort = 'due_date', extra: Partial<Pick<DealView, 'q' | 'payment' | 'owner' | 'direction' | 'hiddenSteps'>> = {}): Record<string, string | number> {
  return { page, per_page: 20, ...dealFilters(filter, sort, extra) }
}

function dealFilters(filter: DealFilter, sort: DealSort, extra: Partial<Pick<DealView, 'q' | 'payment' | 'owner' | 'direction' | 'hiddenSteps'>>): Record<string, string> {
  const q: Record<string, string> = { sort }
  // A working step is asked of the active deals only: a lead marked lost keeps the step it had reached.
  if (extra.hiddenSteps?.length && scopeOf(filter) === 'active') q.hidden_steps = extra.hiddenSteps.join(',')
  if (extra.direction) q.direction = extra.direction
  if (filter === 'completed') q.stage = filter
  else if (isFulfilment(filter) || isCustomStep(filter)) { q.stage = filter; q.focus = 'active' } else q.focus = filter
  if (extra.q?.trim()) q.search = extra.q.trim()
  if (extra.payment) q.payment = extra.payment
  if (extra.owner) q.owner = extra.owner
  return q
}

/** Export the current list in its displayed order across every page. */
export function dealsExportQuery(view: DealView, format: ExportFormat = 'xlsx'): Record<string, string | number> {
  return { list: 'deals', ...dealFilters(view.filter, view.sort, view), ...formatParam(format) }
}

/** How many of the toolbar's filters are set (search, payment, owner). */
export function dealFilterCount(view: DealView): number {
  return [view.q.trim(), view.payment, view.owner, scopeOf(view.filter) === 'active' && view.hiddenSteps?.length].filter(Boolean).length
}

/** A filter pill's count where the server's figure counts exactly what the filter lists; none otherwise. */
export function filterCount(filter: DealFilter, kpis: DealKpis | null | undefined): number | undefined {
  if (!kpis) return undefined
  if (isCustomStep(filter)) return kpis.step_counts?.[filter] ?? 0
  if ((FULFILMENT as readonly string[]).includes(filter) || filter === 'completed_month') return kpis[filter as BuiltinStep | 'completed_month']?.count
  if (filter === 'active') return kpis.total
  if (filter === 'unpaid') return kpis.awaiting_payment?.count
  if (filter === 'closed' || filter === 'cancelled') return kpis[filter as BuiltinStep | 'completed_month']?.count
  return undefined
}

/** Where a deal is: being worked on, completed, or cancelled (the step, or its lead marked lost after the win). */
export type DealState = 'active' | 'completed' | 'cancelled'
export function dealState(deal: Pick<DealRow, 'fulfillment_stage' | 'status'>): DealState {
  if (deal.fulfillment_stage === CANCELLED || deal.status === 'Lost') return 'cancelled'
  return deal.fulfillment_stage === 'completed' ? 'completed' : 'active'
}

/**
 * What a deal's menus offer (the list's "…", the panel's actions), by its state: move on and the steps while active,
 * complete and cancel while active, reopen once completed or cancelled — never a lead marked lost, which is the lead's
 * own stage to change. Paid in full while a known value is not paid; the next step done while one is open.
 */
export function dealActions(deal: Pick<DealRow, 'fulfillment_stage' | 'status' | 'payment_status' | 'total_value'>, working: readonly WorkingStep[] = WORKING): {
  next: Fulfilment | null; complete: boolean; cancel: boolean; reopen: boolean; paidInFull: boolean; steps: boolean
} {
  const state = dealState(deal)
  const lost = deal.status === 'Lost'
  const next = state === 'active' ? nextFulfilment(deal.fulfillment_stage, working) : null
  return {
    next: next === 'completed' ? null : next,
    complete: state === 'active',
    cancel: state === 'active',
    reopen: state !== 'active' && !lost,
    paidInFull: state !== 'cancelled' && amount(deal.total_value) !== null && deal.payment_status !== 'paid',
    steps: !lost,
  }
}

/** `PATCH deals/{id}/stage` to call a deal off, with the person's reason when one is written (at most 1000 letters). */
export function cancelBody(note: string): { stage: typeof CANCELLED; note?: string } {
  const clean = note.trim().slice(0, 1000)
  return clean ? { stage: CANCELLED, note: clean } : { stage: CANCELLED }
}

/** The next fulfilment step after the current one (the first for a deal that has none), none after completed or cancelled. */
export function nextFulfilment(current: string | null | undefined, working: readonly WorkingStep[] = WORKING): Fulfilment | null {
  if (current === CANCELLED || current === 'completed') return null
  const i = working.findIndex(key => key === current)
  return working[i + 1] ?? 'completed'
}

/** How far a deal is: steps done of the five before completed (all five once completed; none for a cancelled one). */
export function fulfilmentProgress(current: string | null | undefined, working: readonly WorkingStep[] = WORKING): { done: number; total: number } {
  const total = working.length
  if (current === 'completed') return { done: total, total }
  return { done: Math.max(0, working.findIndex(key => key === current)), total }
}

/** `PATCH deals/{id}/payment`: the status, and the amount paid when one is typed (zero or more). */
export function paymentBody(status: string, paid: string): { payment_status: Payment; paid_amount?: number } | null {
  if (!isPayment(status)) return null
  const clean = paid.replace(',', '.').trim()
  if (clean === '') return { payment_status: status }
  const n = Number(clean)
  if (!Number.isFinite(n) || n < 0) return null
  return { payment_status: status, paid_amount: Math.round(n * 100) / 100 }
}

/** Paid in full: the state `paid` and the deal's whole value as paid (just the state when its value is unknown). */
export function paidInFullBody(value: string | number | null | undefined): { payment_status: 'paid'; paid_amount?: number } {
  const total = amount(value)
  return total === null ? { payment_status: 'paid' } : { payment_status: 'paid', paid_amount: total }
}

/** What is still owed on a deal (never below zero), or null when its value is unknown. */
export function stillOwed(value: string | number | null | undefined, paid: string | number | null | undefined): number | null {
  const total = amount(value)
  if (total === null) return null
  return Math.max(0, Math.round((total - (amount(paid) ?? 0)) * 100) / 100)
}

/** What a deal is for: the room type, the enquiry type, or the event (the full admin's "Product"). */
export function dealItem(deal: Pick<DealRow, 'deal_product' | 'room_type_requested' | 'inquiry_type' | 'event_name' | 'qbo_invoice'>): string | null {
  return deal.deal_product || deal.qbo_invoice?.items?.map(item => item.name).join(', ') || deal.room_type_requested || deal.inquiry_type || deal.event_name || null
}

/* ─── Columns (crm-settings deal_fields, the full admin's own switch) ────── */

export type DealColumn = 'product_details' | 'amount' | 'payment' | 'fulfillment' | 'next_action' | 'due_date' | 'owner'
export const DEAL_COLUMNS: readonly DealColumn[] = ['product_details', 'amount', 'payment', 'fulfillment', 'next_action', 'due_date', 'owner']
export const DEAL_COLUMN_DEFAULTS: Record<DealColumn, boolean> = {
  product_details: true, amount: true, payment: true, fulfillment: true, next_action: true, due_date: true, owner: true,
}

export function dealColumns(settings: Record<string, unknown> | null | undefined): Record<DealColumn, boolean> {
  return columnsOf(settings, 'deal_fields', DEAL_COLUMN_DEFAULTS)
}

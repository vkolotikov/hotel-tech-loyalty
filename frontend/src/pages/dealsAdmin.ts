import { addDaysToKey, type DayKey } from '../lib/venueTime'
import {
  DEAL_FILTERS, WORKING, isCustomStep, type WorkingStep, dealActions, dealsExportQuery, dealsQuery, scopeOf, scopePills,
  type DealFilter, type DealRow, type DealScope, type DealSort,
} from '../crm/deals/dealLogic'

/**
 * The full admin's Deals page (owner 2026-12-06, "also update the full admin deals page the same way"): its decisions,
 * pure, on the CRM workspace's own deal rules (`crm/deals/dealLogic.ts`) so both admins list, filter and act on a deal
 * alike. Which deal is active, closed or cancelled is the server's (`Crm\DealListQuery`); this only asks for it.
 */

/** The deals hub's and the address's `?view=`: an old `all`, or none, is the active deals. */
export function viewOf(param: string | null | undefined): DealFilter {
  if (!param || param === 'all') return 'active'
  return (isCustomStep(param) || (DEAL_FILTERS as readonly string[]).includes(param)) ? (param as DealFilter) : 'active'
}

/** The address after choosing a view: `active` is left out, every other parameter (the hub's `tab`) kept. */
export function withView(current: URLSearchParams, view: DealFilter): URLSearchParams {
  const next = new URLSearchParams(current)
  if (view === 'active') next.delete('view')
  else next.set('view', view)
  return next
}

/** The pills under the Active / Closed switch: the CRM's own (a view chosen elsewhere shows as a pill while chosen). */
export { scopeOf, scopePills }
export type { DealFilter, DealScope }

/** `GET deals` for the page: ten a page, the view, the sort and the search. */
export function adminDealsQuery(view: DealFilter, page: number, sort: DealSort, search: string): Record<string, string | number> {
  return { ...dealsQuery(view, page, sort, { q: search }), per_page: 10 }
}

/** `GET inquiries/export` of the deals as listed (`list=deals`), every page, in the shown order. */
export function adminExportQuery(view: DealFilter, sort: DealSort, search: string): Record<string, string | number> {
  return dealsExportQuery({ filter: view, sort, page: 1, q: search, payment: '', owner: '' })
}

/** How a next step's day reads beside today (both the venue's calendar days, `YYYY-MM-DD`, never parsed as instants). */
export type DueWord = { kind: 'overdue' } | { kind: 'today' } | { kind: 'tomorrow' } | { kind: 'in_days'; days: number }
export function dueWord(due: string | null | undefined, today: DayKey): DueWord | null {
  const day = due?.slice(0, 10)
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  if (day < today) return { kind: 'overdue' }
  if (day === today) return { kind: 'today' }
  if (day === addDaysToKey(today, 1)) return { kind: 'tomorrow' }
  return { kind: 'in_days', days: Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) }
}

/** A next step still to do: a task type or a day, not yet marked done. */
export function hasOpenStep(deal: Pick<DealRow, 'next_task_type' | 'next_task_due' | 'next_task_completed'>): boolean {
  return !deal.next_task_completed && Boolean(deal.next_task_type || deal.next_task_due)
}

/** The row's "…" menu, in order, by what the deal allows (`dealActions`); dividers fall between the groups. */
export type MenuKey = 'open' | 'task' | 'done' | 'next' | 'complete' | 'paid' | 'customer' | 'reopen' | 'cancel' | '-'
export function dealMenu(deal: DealRow, working: readonly WorkingStep[] = WORKING): MenuKey[] {
  const can = dealActions(deal, working)
  const groups: MenuKey[][] = [
    ['open', 'task', ...(hasOpenStep(deal) ? ['done' as const] : [])],
    [...(can.next ? ['next' as const] : []), ...(can.complete ? ['complete' as const] : []), ...(can.paidInFull ? ['paid' as const] : [])],
    deal.guest_id ? ['customer'] : [],
    can.reopen ? ['reopen'] : [],
    can.cancel ? ['cancel'] : [],
  ]
  return groups.filter(g => g.length > 0).flatMap((g, i) => (i === 0 ? g : ['-' as const, ...g]))
}

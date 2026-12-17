import { formatMonthly, type PackageKey } from './productSignup'
import type { PackageCardModel, Period, TierRow } from './productPackages'
import { amounts, type PlanCurrency, type PlanMoney } from './planPrices'

/**
 * Plan & products (/account/products, owner 2026-11-02): what the page decides, kept pure so it is tested without a
 * browser. Every figure and every "may" is the server's (GET /v1/auth/modules); the page only places them.
 */
export type ModuleKey = 'appointments' | 'loyalty' | 'content' | 'crm' | 'time'

/** One package a product could move to (or be added in), as the server prices it. */
export interface PackageOption extends PlanMoney {
  package: PackageKey
  plan_slug: string
  available: boolean
  monthly_amount: number | null
  yearly_amount: number | null
  /** What the whole plan's monthly price changes by; negative for a smaller package. */
  extra_monthly_amount: number | null
  features: Record<string, string>
}

export interface ProductRow {
  key: ModuleKey
  held: boolean
  /** The package held; null when not held. Absent for a full customer. */
  package?: PackageKey | null
  can_remove?: boolean
  /** For a product held: its other packages; for one not held: each package it can be added in. */
  options?: PackageOption[]
  /** The product's packages on their own, cheapest first: each one's price and what it grants (2026-12-04). */
  tiers?: TierRow[]
}

/** One choice of packages for the products held, with the plan it makes and that plan's price. */
export interface PlanChoice extends PlanMoney {
  packages: Partial<Record<ModuleKey, PackageKey>>
  plan_slug: string
  available: boolean
  monthly_amount: number | null
  yearly_amount: number | null
}

export interface ModulesState {
  organization: { name: string }
  on_modules: boolean
  modules: ModuleKey[]
  packages: Partial<Record<ModuleKey, PackageKey>>
  landing: ModuleKey | null
  plan: (PlanMoney & { slug: string; monthly_amount: number | null; yearly_amount: number | null; features?: Record<string, string> }) | null
  subscription: {
    status: string | null; active: boolean; plan_slug: string | null; trial_end: string | null; period_end: string | null
    /** In a trial: whether Stripe already has the subscription (a card was saved). Null or absent: not known. */
    card_on_file?: boolean | null
    checkout_reference?: string | null
    cancel_at_period_end?: boolean | null
    billing_interval?: 'MONTHLY' | 'YEARLY' | null
  }
  products: ProductRow[]
  /** Every choice of packages paying for the plan can name (2026-12-04); absent from an older server. */
  choices?: PlanChoice[]
  can_manage: boolean
  billing_available: boolean
  yearly_discount_percent: number
}

export type PlanStatus = 'trial' | 'active' | 'overdue' | 'paused' | 'ended'

/** How the plan stands, from billing's status. */
export function planStatus(state: Pick<ModulesState, 'subscription'>): PlanStatus {
  const status = (state.subscription.status ?? '').toUpperCase()
  if (status === 'PAUSED') return 'paused'
  if (status === 'TRIALING') return 'trial'
  if (status === 'ACTIVE' || status === 'LOCAL') return 'active'
  if (status === 'PAST_DUE' || status === 'PAST_DUE_GRACE' || status === 'UNPAID') return 'overdue'
  return 'ended'
}

/**
 * The plan's main action for an owner or manager: pay for the trial, manage the card, or start it again. A trial
 * whose card is already saved has nothing left to pay for: its card and invoices, like a paid plan (before
 * 2026-12-04 it was offered "Pay" again, and billing refused the second payment).
 */
export function planAction(state: ModulesState): 'activate' | 'portal' | 'restart' | null {
  if (!state.on_modules || !state.can_manage || !state.billing_available) return null
  const status = planStatus(state)
  if (state.subscription.cancel_at_period_end && status !== 'ended') return 'portal'
  if (status === 'trial') return state.subscription.card_on_file === true ? 'portal' : 'activate'
  if (status === 'ended') return 'restart'
  return 'portal'
}

/** `?subscribe=1`: the address a workspace's trial notice and billing's emails lead to opens the packages at once. */
export function wantsSubscribe(search: string): boolean {
  return new URLSearchParams(search).get('subscribe') === '1'
}

/**
 * Whether the packages with their prices are open when the page is first drawn: always for a plan that ended (there
 * is nothing else to do), and wherever the address asks. Otherwise a button opens them.
 */
export function subscribeStartsOpen(state: ModulesState, asked: boolean): boolean {
  if (!state.on_modules || state.subscription.cancel_at_period_end) return false
  return asked || planAction(state) === 'restart'
}

/** The products held, in the server's order: the ones a package is chosen for when paying. */
export function heldProducts(state: Pick<ModulesState, 'products'>): ProductRow[] {
  return state.products.filter(row => row.held)
}

/** The choice of packages that equals the picks, product for product. Null when the server named none (or an older server). */
export function choiceFor(state: Pick<ModulesState, 'choices' | 'products'>, picks: Partial<Record<ModuleKey, PackageKey>>): PlanChoice | null {
  const held = heldProducts(state).map(row => row.key)
  return (state.choices ?? []).find(choice => held.every(key => choice.packages[key] === picks[key]) && Object.keys(choice.packages).length === held.length) ?? null
}

/** What a choice costs for a period, in the smallest unit; null when it has no price for it. */
export function choiceAmount(choice: PlanChoice | null, period: Period): number | null {
  if (!choice) return null
  return period === 'YEARLY' ? choice.yearly_amount : choice.monthly_amount
}

/** Whether a choice can be paid for online in a period: billing sells it and has a price for that period. */
export function canPayFor(choice: PlanChoice | null, period: Period): boolean {
  return choice !== null && choice.available && choiceAmount(choice, period) != null
}

/** Yearly is offered when at least one choice has a year's price; a choice without one says so when picked. */
export function yearlyChoices(state: Pick<ModulesState, 'choices'>): boolean {
  return (state.choices ?? []).some(choice => choice.available && choice.yearly_amount != null)
}

/**
 * Back from Stripe with "paid", and the page still offers to pay: the webhook has not reached billing yet (or billing
 * has not reached here). Read again, a few times, before the customer concludes the payment was lost.
 */
export function awaitsPayment(state: ModulesState): boolean {
  const action = planAction(state)
  return action === 'activate' || action === 'restart'
}

/**
 * The workspaces still say "free trial until …" (the sign-in answer this device keeps) while the plan read just now is
 * no longer a trial waiting for a card: paid, its card saved, or over. The sign-in answer is then read again, so the
 * notice goes without signing in again (a payment finished on Stripe's page in a tab that was closed there).
 */
export function trialNoticeIsStale(state: ModulesState | undefined, noticeEnd: string | null): boolean {
  if (!state || noticeEnd === null || !state.on_modules) return false
  return planStatus(state) !== 'trial' || state.subscription.card_on_file === true
}

/** The pauses between those readings, in milliseconds: at once, then a little longer each time, for about half a minute. */
export const PAYMENT_READINGS: readonly number[] = [0, 2000, 4000, 8000, 15000]

/** Paying (activate, restart) asks monthly or yearly; yearly only where the plan has a yearly price. */
export function payIntervals(state: Pick<ModulesState, 'plan'>): ('MONTHLY' | 'YEARLY')[] {
  return state.plan?.yearly_amount != null ? ['MONTHLY', 'YEARLY'] : ['MONTHLY']
}

/** What a product's card offers: open it, add it, ask someone who may, or say it cannot be bought online yet. */
function canEditPlan(state: Pick<ModulesState, 'subscription'>) {
  return state.subscription.active && !state.subscription.cancel_at_period_end &&
    (planStatus(state) === 'trial' || planStatus(state) === 'active')
}

export function productAction(row: ProductRow, state: Pick<ModulesState, 'can_manage' | 'on_modules' | 'subscription'>): 'open' | 'add' | 'ask' | 'unavailable' | 'inactive' {
  if (row.held) return 'open'
  if (!(row.options ?? []).some(o => o.available)) return 'unavailable'
  if (!canEditPlan(state)) return 'inactive'
  return state.can_manage ? 'add' : 'ask'
}

/** Whether an owner or manager may move a held product to another package now. */
export function canChangePackage(row: ProductRow, state: Pick<ModulesState, 'can_manage' | 'on_modules' | 'subscription'>): boolean {
  return row.held && state.on_modules && state.can_manage && canEditPlan(state) && (row.options ?? []).some(o => o.available)
}

/** Whether an owner or manager may take a held product off the plan (the server says which may go). */
export function canRemove(row: ProductRow, state: Pick<ModulesState, 'can_manage' | 'subscription'>): boolean {
  return row.held && row.can_remove === true && state.can_manage && canEditPlan(state)
}

/**
 * The cards of a product's Add and Change package panels: each package it could move to, with what the whole plan's
 * monthly price changes by in large type ("+€64", "−€36": the server's difference, never the package's own price,
 * which is not what the customer pays more) and the package's lines from the product's own cards.
 */
export function optionCards(options: PackageOption[], tierCards: PackageCardModel[], locale: string, currency?: PlanCurrency): PackageCardModel[] {
  return options.map(option => {
    const shown = amounts(option, currency)
    const diff = shown.extra_monthly_amount
    const amount = diff == null ? null : formatMonthly(Math.abs(diff), shown.currency, locale)
    return {
      key: option.package,
      price: amount == null || diff == null ? null : `${diff < 0 ? '−' : '+'}${amount}`,
      note: null,
      lines: tierCards.find(card => card.key === option.package)?.lines ?? [],
    }
  })
}

/** The option to pick first in a list: Standard when it can be had, else the first that can. */
export function firstPick(options: PackageOption[]): PackageKey | null {
  return (options.find(o => o.package === 'standard' && o.available) ?? options.find(o => o.available))?.package ?? null
}

/** The products this page lists: the ones held first, then the others, each in the server's order. */
export function orderedProducts(rows: ProductRow[]): ProductRow[] {
  return [...rows.filter(r => r.held), ...rows.filter(r => !r.held)]
}

/** The workspace each product opens. */
export const PRODUCT_HOME: Record<ModuleKey, string> = { appointments: '/appointments', loyalty: '/loyalty', content: '/content', crm: '/crm', time: '/time' }

const MODULE_ORDER: readonly ModuleKey[] = ['appointments', 'loyalty', 'content', 'crm', 'time']

/** A product's name with its package: "HexaTech Loyalty Pro" (Standard and Appointments' one package carry no word). */
export function productName(module: ModuleKey, names: Record<ModuleKey, string>, pkg?: PackageKey | null, packageNames?: Record<PackageKey, string>): string {
  return pkg && pkg !== 'standard' && packageNames ? `${names[module]} ${packageNames[pkg]}` : names[module]
}

/** The plan's name: its products' names with their packages, in the server's order. */
export function planName(packages: Partial<Record<ModuleKey, PackageKey>> | ModuleKey[], names: Record<ModuleKey, string>, packageNames?: Record<PackageKey, string>): string {
  const chosen: Partial<Record<ModuleKey, PackageKey>> = Array.isArray(packages) ? Object.fromEntries(packages.map(m => [m, 'standard'])) : packages
  return MODULE_ORDER.filter(m => chosen[m]).map(m => productName(m, names, chosen[m], packageNames)).join(' + ')
}

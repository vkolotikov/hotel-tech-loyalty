import type { TFunction } from 'i18next'
import { ALL_FEATURES, PLAN_DISPLAY_ORDER, PLAN_FEATURES, featureDetail, featureLabel } from '../lib/planFeatures'
import { formatMonthly, packageLines, packageSlug, PACKAGES, type ModulePlan, type PackageKey, type PackageLine, type SignupProduct } from './productSignup'

/**
 * A product's packages, shown before one is chosen (owner 2026-12-04: "make packages visible in see packages option").
 * The same cards serve each product's sign-up page, the list of all five tools and Plan & products, so what Lite,
 * Standard and Pro are reads the same everywhere. Every price and every line is the server's: the catalogue
 * (GET /v1/modules) or the `tiers` of GET /v1/auth/modules. Pure, so it is tested without a browser.
 */

/** One package of one product on its own: its price and what it grants. */
export interface TierRow {
  package: PackageKey
  monthly_amount: number | null
  yearly_amount?: number | null
  currency: string
  features?: Record<string, string>
}

/** How a plan is paid, as billing names it. */
export type Period = 'MONTHLY' | 'YEARLY'

export interface PackageCardModel<K extends string = PackageKey> {
  key: K
  /** The card's title; a product's package is named by its key (Lite, Standard, Pro). */
  name?: string
  /** The figure in large type: a month's price ("€85"; yearly: the month it works out at). Null: the server gave none. */
  price: string | null
  /** Under the price: the year's price for yearly ("€867 billed yearly"), else nothing. */
  note: string | null
  lines: PackageLine[]
}

/** The catalogue's rows for one product alone, cheapest first; a package the catalogue lacks or does not sell is left out. */
export function tiersOf(plans: ModulePlan[] | null | undefined, product: SignupProduct): TierRow[] {
  return PACKAGES.flatMap(key => {
    const plan = (plans ?? []).find(p => p.slug === packageSlug(product, key))
    return plan && plan.available !== false
      ? [{ package: key, monthly_amount: plan.monthly_amount, yearly_amount: plan.yearly_amount ?? null, currency: plan.currency, features: plan.features }]
      : []
  })
}

/** The smallest monthly price among a product's packages: what "from" names. Null when none has a price. */
export function fromAmount(tiers: TierRow[]): { amount: number; currency: string } | null {
  const priced = tiers.filter((tier): tier is TierRow & { monthly_amount: number } => tier.monthly_amount != null)
  if (priced.length === 0) return null
  const cheapest = priced.reduce((least, tier) => (tier.monthly_amount < least.monthly_amount ? tier : least))
  return { amount: cheapest.monthly_amount, currency: cheapest.currency }
}

/** "€49", in the visitor's language; null when no package has a price. */
export function fromPrice(tiers: TierRow[], locale: string): string | null {
  const least = fromAmount(tiers)
  return least ? formatMonthly(least.amount, least.currency, locale) : null
}

/** Yearly is offered only where every package shown has a year's price: a switch that changes one card and not another misleads. */
export function yearlyOffered(tiers: TierRow[]): boolean {
  return tiers.length > 0 && tiers.every(tier => tier.yearly_amount != null)
}

/** The period the cards show: yearly only where it is offered. */
export function shownPeriod(tiers: TierRow[], wanted: Period): Period {
  return wanted === 'YEARLY' && yearlyOffered(tiers) ? 'YEARLY' : 'MONTHLY'
}

/** A product's cards for a period. `billedYearly` words the year's price ("€867 billed yearly"). */
export function packageCards(product: SignupProduct, tiers: TierRow[], period: Period, t: TFunction, locale: string, billedYearly: (price: string) => string): PackageCardModel[] {
  const lite = tiers.find(tier => tier.package === 'lite')?.features
  const yearly = shownPeriod(tiers, period) === 'YEARLY'
  return tiers.map(tier => {
    const year = yearly && tier.yearly_amount != null ? formatMonthly(tier.yearly_amount, tier.currency, locale) : null
    return {
      key: tier.package,
      price: yearly && tier.yearly_amount != null
        ? formatMonthly(Math.round(tier.yearly_amount / 12), tier.currency, locale)
        : formatMonthly(tier.monthly_amount, tier.currency, locale),
      note: year ? billedYearly(year) : null,
      lines: packageLines(product, tier.features, lite, t, locale),
    }
  })
}

/** `?packages=1` on a product's sign-up page opens its packages at once (the link from the list of tools, or an email). */
export function wantsPackages(search: string): boolean {
  return new URLSearchParams(search).get('packages') === '1'
}

/** The words the package cards and the list of tools share. Literal keys, so the locale sweep checks every one. */
export function packageWords(t: TFunction) {
  return {
    see: t('auth.product.packages.see', 'See packages'),
    hide: t('auth.product.packages.hide', 'Hide packages'),
    title: (product: string) => t('auth.product.packages.title', { product, defaultValue: '{{product}}: packages and prices' }),
    from: (price: string) => t('auth.product.packages.from', { price, defaultValue: 'From {{price}} a month' }),
    thenFrom: (price: string) => t('auth.product.packages.then_from', { price, defaultValue: 'Then from {{price}} a month.' }),
    trialMark: t('auth.product.packages.trial_mark', 'Your trial'),
    trialNote: (days: number) => t('auth.product.packages.trial_note', { days, defaultValue: 'Your {{days}}-day trial runs on Standard. You choose Lite, Standard or Pro when you subscribe; nothing is charged before.' }),
    monthly: t('auth.product.packages.monthly', 'Monthly'),
    yearly: t('auth.product.packages.yearly', 'Yearly'),
    notIncluded: t('auth.product.packages.not_included', 'Not included'),
    perMonth: t('auth.product.per_month', 'per month'),
    billing: t('auth.product.billing', 'Billing period'),
    save: (percent: number) => t('auth.product.save', { percent, defaultValue: 'Save {{percent}}%' }),
    billedYearly: (price: string) => t('auth.product.billed_yearly', { price, defaultValue: '{{price}} billed yearly' }),
    trial: (days: number) => t('auth.product.trial', { days, defaultValue: '{{days}}-day free trial, no card needed' }),
    startTrial: t('auth.product.packages.start_trial', 'Start free trial'),
    signIn: t('auth.product.packages.sign_in', 'Sign in'),
    allTools: t('auth.product.packages.all_tools', 'All HexaTech tools'),
    oneTool: t('auth.product.packages.one_tool', 'Only need one tool?'),
    toolsTitle: t('auth.product.packages.tools_title', 'HexaTech tools'),
    toolsHeading: t('auth.product.packages.tools_heading', 'Pick the tool you need'),
    toolsSub: t('auth.product.packages.tools_sub', 'Each one works on its own. Start a free trial, then subscribe to that tool alone. You can add another at any time.'),
  }
}

/**
 * The full suite's plans on its sign-up page (owner 2026-12-07): the same cards as a product's packages, one press
 * away under the same two-step card. GET /v1/plans also lists plans the admin's Billing still sells (HexaTech
 * Appointments on its own); a tool sold on its own has its own sign-up page, so this page keeps Starter, Growth and
 * Enterprise alone, in that order.
 */
export interface SuitePlan {
  slug: string
  name: string
  /** In cents, as billing gives them. */
  monthlyAmount: number
  yearlyAmount?: number | null
  currency: string
  trialDays?: number
}

export function suitePlansOnly<T extends { slug: string }>(plans: readonly T[]): T[] {
  return PLAN_DISPLAY_ORDER.flatMap(slug => plans.filter(plan => plan.slug === slug).slice(0, 1))
}

/** Yearly is offered only where every plan has a year's price. */
export function suiteYearlyOffered(plans: readonly SuitePlan[]): boolean {
  return plans.length > 0 && plans.every(plan => plan.yearlyAmount != null && plan.yearlyAmount > 0)
}

/** What paying yearly saves, in whole percent, by the dearest plan's prices; null where yearly is not offered. */
export function suiteYearlySaving(plans: readonly SuitePlan[]): number | null {
  if (!suiteYearlyOffered(plans)) return null
  const plan = plans.reduce((top, p) => (p.monthlyAmount > top.monthlyAmount ? p : top))
  const percent = Math.round((1 - (plan.yearlyAmount as number) / (12 * plan.monthlyAmount)) * 100)
  return percent > 0 ? percent : null
}

/** "Then from $149 a month": the cheapest plan's monthly price. */
export function suiteFromPrice(plans: readonly SuitePlan[], locale: string): string | null {
  if (plans.length === 0) return null
  const cheapest = plans.reduce((least, p) => (p.monthlyAmount < least.monthlyAmount ? p : least))
  return formatMonthly(cheapest.monthlyAmount, cheapest.currency, locale)
}

/** The suite's cards for a period: each plan's price and every feature line, included or not (lib/planFeatures). */
export function suiteCards(plans: readonly SuitePlan[], period: Period, t: TFunction, locale: string, billedYearly: (price: string) => string): PackageCardModel<string>[] {
  const yearly = period === 'YEARLY' && suiteYearlyOffered(plans)
  return plans.map(plan => {
    const features = PLAN_FEATURES[plan.slug] ?? {}
    const year = yearly ? formatMonthly(plan.yearlyAmount as number, plan.currency, locale) : null
    return {
      key: plan.slug,
      name: plan.name,
      price: yearly
        ? formatMonthly(Math.round((plan.yearlyAmount as number) / 12), plan.currency, locale)
        : formatMonthly(plan.monthlyAmount, plan.currency, locale),
      note: year ? billedYearly(year) : null,
      lines: ALL_FEATURES.map(feature => {
        const value = features[feature.key]
        const included = value === true || typeof value === 'string'
        const detail = typeof value === 'string' ? ` — ${featureDetail(plan.slug, feature.key, value, t)}` : ''
        return { text: featureLabel(feature.key, t) + detail, included }
      }),
    }
  })
}

/** The suite's plan words. Literal keys, so the locale sweep checks every one. */
export function suiteWords(t: TFunction) {
  return {
    see: t('auth.product.suite.see', 'See plans'),
    hide: t('auth.product.suite.hide', 'Hide plans'),
    title: t('auth.product.suite.title', 'HexaTech plans and prices'),
    legend: t('auth.product.suite.legend', 'Choose the plan for your trial'),
    trialNote: (days: number, plan: string) => t('auth.product.suite.trial_note', { days, plan, defaultValue: 'Your {{days}}-day trial runs on {{plan}}. Choose another plan above, or change it when you subscribe; nothing is charged before.' }),
  }
}

import type { TFunction } from 'i18next'
import { formatMonthly } from './productSignup'

export const PLAN_CURRENCIES = ['GBP', 'EUR', 'USD'] as const
export type PlanCurrency = typeof PLAN_CURRENCIES[number]
export const DISPLAY_PRICES = { params: { display_prices: 1 } }

export function planCurrency(value: string | null): PlanCurrency {
  return PLAN_CURRENCIES.find(code => code === value) ?? 'GBP'
}

interface Amounts {
  monthly_amount: number | null
  yearly_amount?: number | null
  extra_monthly_amount?: number | null
}

export interface PlanMoney {
  currency: string
  estimates?: Partial<Record<PlanCurrency, Amounts>>
}

// Suite prices are camelCase in billing. Module prices and all estimates use minor units in snake_case.
type PricedPlan = PlanMoney & (Amounts | { monthlyAmount: number; yearlyAmount?: number | null })

export function amounts(plan: PricedPlan, currency?: PlanCurrency): Amounts & { currency: string } {
  const estimate = currency && plan.estimates?.[currency]
  if (currency && estimate) return { ...estimate, currency }
  if ('monthlyAmount' in plan) return { monthly_amount: plan.monthlyAmount, yearly_amount: plan.yearlyAmount, currency: plan.currency }
  return plan
}

export function billingLabel(plan: PricedPlan, yearly: boolean, t: TFunction, locale: string) {
  const original = amounts(plan)
  const price = formatMonthly(yearly ? original.yearly_amount : original.monthly_amount, original.currency, locale)
  if (!price) return null
  return yearly
    ? t('auth.product.currency.billed_yearly', { price, defaultValue: 'Billed at {{price}} per year' })
    : t('auth.product.currency.billed_monthly', { price, defaultValue: 'Billed at {{price}} per month' })
}

/** Only an estimate can change on a currency switch. The charge always uses the untouched billing row. */
export function cardPrice(plan: PricedPlan, yearly: boolean, t: TFunction, locale: string, billedYearly: (price: string) => string, currency?: PlanCurrency) {
  const shown = amounts(plan, currency)
  const converted = shown.currency.toUpperCase() !== plan.currency.toUpperCase()
  const year = yearly ? formatMonthly(shown.yearly_amount, shown.currency, locale) : null
  const monthly = yearly && shown.yearly_amount != null ? Math.round(shown.yearly_amount / 12) : shown.monthly_amount
  return {
    price: formatMonthly(monthly, shown.currency, locale),
    note: !year ? null : converted
      ? t('auth.product.currency.annual_estimate', { price: year, defaultValue: 'About {{price}} per year' })
      : billedYearly(year),
    charge: converted ? billingLabel(plan, yearly, t, locale) : null,
  }
}

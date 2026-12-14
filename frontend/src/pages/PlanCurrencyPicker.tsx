import type { usePlanCurrency } from '../hooks/usePlanCurrency'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { PLAN_CURRENCIES, planCurrency, type PlanCurrency, type PlanMoney } from './planPrices'

const SYMBOL = { GBP: '£', EUR: '€', USD: '$' }

export function PlanCurrencyPicker({ currency, selectCurrency }: ReturnType<typeof usePlanCurrency>) {
  const { t } = useTranslation()
  return (
    <label className="relative inline-flex shrink-0 items-center">
      <select aria-label={t('auth.product.currency.label', 'Display currency')} data-plan-currency=""
        value={currency} onChange={event => selectCurrency(planCurrency(event.target.value))}
        className="h-[34px] cursor-pointer appearance-none rounded-lg border border-white/10 bg-slate-950/50 pl-3 pr-7 text-xs font-semibold tracking-wide text-slate-200 transition [color-scheme:dark] hover:border-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400">
        {PLAN_CURRENCIES.map(code => <option className="bg-slate-900" key={code} value={code}>{SYMBOL[code]} {code}</option>)}
      </select>
      <ChevronDown size={12} aria-hidden="true" className="pointer-events-none absolute right-2.5 text-slate-400" />
    </label>
  )
}

/** Keep the distinction visible even when the cards are closed and only a starting price is shown. */
export function CurrencyNotice({ plan, currency, className }: { plan?: PlanMoney | null; currency?: PlanCurrency; className: string }) {
  const { t } = useTranslation()
  const billed = plan?.currency.toUpperCase()
  if (!currency || !billed || currency === billed) return null
  return (
    <p role="status" data-currency-notice="" className={className}>
      {plan?.estimates?.[currency]
        ? t('auth.product.currency.estimate', { currency, billed, defaultValue: 'Estimates in {{currency}}. Billed in {{billed}}.' })
        : t('auth.product.currency.unavailable', { currency, billed, defaultValue: '{{currency}} rate unavailable. Showing prices in {{billed}}.' })}
    </p>
  )
}

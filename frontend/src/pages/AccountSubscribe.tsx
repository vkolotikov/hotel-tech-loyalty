import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CreditCard } from 'lucide-react'
import { formatMonthly, PACKAGE_NAMES, type PackageKey } from './productSignup'
import { amounts, billingLabel, type PlanCurrency } from './planPrices'
import { packageCards, packageWords, type Period } from './productPackages'
import { PackageCards, PeriodSwitch } from './PackageCards'
import {
  canPayFor, choiceFor, heldProducts, planName, planStatus, yearlyChoices, type ModuleKey, type ModulesState,
} from './accountProducts'

/**
 * Plan & products: the packages of what the plan holds, side by side, and the way to pay (owner 2026-12-04: "make
 * packages visible … easy, logical to get trial and make a subscription"). An owner or a manager picks a package for
 * each product and monthly or yearly, sees what the plan then costs and goes to Stripe's page; everybody else only
 * reads. Every price is the server's: each card the product's own (`tiers`), the total the plan's (`choices`). The
 * page sends the packages and the period, never an amount.
 */
export function SubscribePanel({ state, names, canPay, busy, working, onPay, onClose, currency }: {
  currency?: PlanCurrency
  state: ModulesState
  names: Record<ModuleKey, string>
  /** An owner or a manager whose plan can be paid for now; false only shows the packages. */
  canPay: boolean
  /** Something on the page is being saved: nothing here can be pressed. */
  busy: boolean
  /** This panel's own payment is on its way to Stripe. */
  working: boolean
  onPay: (period: Period, packages: Partial<Record<ModuleKey, PackageKey>>) => void
  /** Closes the panel; absent where it cannot be closed (a plan that ended). */
  onClose?: () => void
}) {
  const { t, i18n } = useTranslation()
  const words = packageWords(t)
  const [picks, setPicks] = useState<Partial<Record<ModuleKey, PackageKey>>>(() => ({ ...state.packages }))
  const [wanted, setWanted] = useState<Period>(state.subscription.billing_interval ?? 'MONTHLY')
  const held = heldProducts(state)
  const status = planStatus(state)
  const yearly = yearlyChoices(state)
  const period: Period = yearly ? wanted : 'MONTHLY'
  const choice = choiceFor(state, picks)
  const shown = choice && amounts(choice, currency)
  const price = shown && formatMonthly(period === 'YEARLY' ? shown.yearly_amount : shown.monthly_amount, shown.currency, i18n.language)
  const payable = canPayFor(choice, period)
  const plan = planName(picks, names, PACKAGE_NAMES)
  const save = words.save(state.yearly_discount_percent ?? 15)
  const trialEnd = state.subscription.trial_end ? new Date(state.subscription.trial_end).toLocaleDateString(i18n.language) : null
  const mark = status === 'trial' ? words.trialMark : t('account.products.subscribe.current', 'Current')

  return (
    <div data-subscribe={canPay ? 'pay' : 'view'} className="mt-4 rounded-lg border border-hx-0e1a24/15 bg-hx-eaeef2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{canPay ? t('account.products.subscribe.title', 'Choose your package') : t('account.products.subscribe.title_view', 'Packages and prices')}</h3>
        {yearly && (
          <PeriodSwitch value={period} onChange={setWanted} tone="light" label={words.billing} monthly={words.monthly} yearly={words.yearly} save={save} />
        )}
      </div>

      <div className="mt-3 space-y-4">
        {held.map(row => {
          const cards = packageCards(row.key, row.tiers ?? [], period, t, i18n.language, words.billedYearly, currency)
          const current = state.packages[row.key]
          return (
            <div key={row.key} data-subscribe-product={row.key}>
              {held.length > 1 && <h4 className="mb-2 text-sm font-semibold">{names[row.key]}</h4>}
              <PackageCards tone="light" cards={cards} perMonth={words.perMonth} notIncluded={words.notIncluded}
                marks={current ? { [current]: mark } : undefined}
                choose={canPay ? {
                  name: `subscribe-${row.key}`,
                  legend: t('account.products.subscribe.legend', { product: names[row.key], defaultValue: '{{product}}: choose a package' }),
                  value: picks[row.key] ?? null,
                  onChange: key => setPicks(prev => ({ ...prev, [row.key]: key })),
                  disabled: busy,
                } : undefined} />
            </div>
          )
        })}
      </div>

      {canPay && (
        <>
          <p data-subscribe-total="" className="mt-4 text-sm font-medium">
            {!payable || !price
              ? t('account.products.subscribe.not_online', 'This choice cannot be bought online yet. Choose another, or contact HexaTech.')
              : period === 'YEARLY'
                ? t('account.products.subscribe.total_yearly', { plan, price, save, defaultValue: '{{plan}}: {{price}} a year ({{save}})' })
                : t('account.products.subscribe.total_monthly', { plan, price, defaultValue: '{{plan}}: {{price}} a month' })}
          </p>
          {payable && choice && currency && choice.estimates?.[currency] && (
            <p data-subscribe-charge="" className="mt-1 text-sm font-semibold">{billingLabel(choice, period === 'YEARLY', t, i18n.language)}</p>
          )}
          <p className="mt-1 text-xs text-hx-54626e">
            {status === 'trial' && trialEnd
              ? t('account.products.subscribe.note_trial', { date: trialEnd, defaultValue: 'Your card is charged when your free trial ends on {{date}}, not before. You can cancel at any time.' })
              : t('account.products.subscribe.note_ended', 'You pay on Stripe’s secure page. Your workspace opens again as soon as the payment is through.')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" data-pay={period} onClick={() => onPay(period, picks)} disabled={busy || !payable}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-hx-0e1a24 px-4 text-sm font-medium text-hx-f4f6f8 disabled:opacity-60">
              <CreditCard size={16} aria-hidden="true" />
              {working ? t('account.products.working', 'One moment…') : t('account.products.subscribe.pay', 'Continue to payment')}
            </button>
            {onClose && (
              <button type="button" onClick={onClose} disabled={busy}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-hx-0e1a24/20 px-3 text-sm font-medium disabled:opacity-60">
                {t('account.products.cancel', 'Not now')}
              </button>
            )}
          </div>
        </>
      )}
      {!canPay && onClose && (
        <div className="mt-3">
          <button type="button" onClick={onClose} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-hx-0e1a24/20 px-3 text-sm font-medium">
            {words.hide}
          </button>
        </div>
      )}
    </div>
  )
}

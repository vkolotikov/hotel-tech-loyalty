import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Minus } from 'lucide-react'
import { CurrencyNotice } from './PlanCurrencyPicker'
import type { PlanCurrency } from './planPrices'
import { PACKAGE_NAMES, type ModulePlan, type PackageKey, type SignupProduct } from './productSignup'
import { fromPrice, packageCards, packageWords, shownPeriod, suiteCards, suiteFromPrice, suiteWords, suiteYearlySaving, tiersOf, yearlyOffered, type PackageCardModel, type Period, type SuitePlan, type TierRow } from './productPackages'

/**
 * A product's packages side by side (owner 2026-12-04): what Lite, Standard and Pro cost and include, the same on a
 * product's sign-up page, on the list of all tools (both dark) and on Plan & products (light). With `choose` each card
 * is one choice of a radio group; without, they are only read. Every figure and line comes from productPackages.ts.
 */
type Tone = 'dark' | 'light'

const TONE: Record<Tone, { card: string; chosen: string; name: string; mark: string; price: string; soft: string; yes: string; no: string; off: string; focus: string }> = {
  dark: {
    card: 'border-white/10 bg-slate-900/60',
    chosen: 'has-checked:border-blue-400 has-checked:ring-1 has-checked:ring-blue-400',
    name: 'text-white',
    mark: 'bg-blue-500/15 text-blue-300',
    price: 'text-white',
    soft: 'text-slate-400',
    yes: 'text-slate-200',
    no: 'text-slate-500',
    off: 'text-slate-600',
    focus: 'has-focus-visible:ring-2 has-focus-visible:ring-blue-400',
  },
  light: {
    card: 'border-hx-0e1a24/15 bg-hx-f4f6f8',
    chosen: 'has-checked:border-hx-0e1a24 has-checked:ring-1 has-checked:ring-hx-0e1a24',
    name: 'text-hx-1b2a34',
    mark: 'bg-hx-0e1a24 text-hx-f4f6f8',
    price: 'text-hx-1b2a34',
    soft: 'text-hx-54626e',
    yes: 'text-hx-1b2a34',
    no: 'text-hx-54626e',
    off: 'text-hx-54626e',
    focus: 'has-focus-visible:ring-2 has-focus-visible:ring-hx-0e1a24',
  },
}

export interface PackageChoice<K extends string = PackageKey> {
  /** The radio group's name: one per product on a page. */
  name: string
  /** What the group asks, for assistive technology. */
  legend: string
  value: K | null
  onChange: (key: K) => void
  /** Packages that cannot be chosen, each with why ("not online yet"). */
  unavailable?: Partial<Record<K, string>>
  disabled?: boolean
}

export function PackageCards<K extends string = PackageKey>({ cards, tone, marks, choose, perMonth, notIncluded }: {
  cards: PackageCardModel<K>[]
  tone: Tone
  /** A small label on a card: "Your trial", "Current". */
  marks?: Partial<Record<K, string>>
  choose?: PackageChoice<K>
  /** After the price: "per month". */
  perMonth: string
  /** Said before a line the package does not include, for whoever cannot see the dash. */
  notIncluded: string
}) {
  const c = TONE[tone]
  const body = (card: PackageCardModel<K>, why?: string) => (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-sm font-semibold ${c.name}`}>{card.name ?? PACKAGE_NAMES[card.key as PackageKey]}</span>
        {marks?.[card.key] && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c.mark}`}>{marks[card.key]}</span>}
      </div>
      {card.price && (
        <div className="mt-2">
          <span className={`text-2xl font-bold tracking-tight ${c.price}`}>{card.price}</span>
          <span className={`ml-1 text-sm ${c.soft}`}>{perMonth}</span>
        </div>
      )}
      {card.note && <div className={`text-xs ${c.soft}`}>{card.note}</div>}
      {card.charge && <div className={`mt-1 text-xs ${c.soft}`}>{card.charge}</div>}
      {why && <div className={`mt-1 text-xs ${c.soft}`}>{why}</div>}
      <ul className="mt-3 space-y-1.5 text-[13px] leading-snug">
        {card.lines.map(line => (
          <li key={line.text} className={`flex items-start gap-2 ${line.included ? c.yes : c.no}`}>
            {line.included
              ? <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-500" />
              : <Minus size={14} aria-hidden="true" className={`mt-0.5 shrink-0 ${c.off}`} />}
            <span>{!line.included && <span className="sr-only">{notIncluded}: </span>}{line.text}</span>
          </li>
        ))}
      </ul>
    </>
  )
  const grid = `grid gap-3 ${cards.length >= 3 ? 'sm:grid-cols-3' : cards.length === 2 ? 'sm:grid-cols-2' : ''}`

  if (!choose) {
    return (
      <div className={grid}>
        {cards.map(card => (
          <article key={card.key} data-package={card.key} className={`rounded-xl border p-4 ${c.card}`}>{body(card)}</article>
        ))}
      </div>
    )
  }
  return (
    <fieldset disabled={choose.disabled} className="min-w-0">
      <legend className="sr-only">{choose.legend}</legend>
      <div className={grid}>
        {cards.map(card => {
          const why = choose.unavailable?.[card.key]
          return (
            <label key={card.key} data-package={card.key}
              className={`relative block rounded-xl border p-4 transition-colors ${c.card} ${c.chosen} ${c.focus} ${why ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="radio" name={choose.name} value={card.key} checked={choose.value === card.key} disabled={Boolean(why)}
                onChange={() => choose.onChange(card.key)} className="sr-only" />
              {body(card, why)}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Monthly or yearly: two buttons, the pressed one filled. Drawn only where yearly is offered. */
export function PeriodSwitch({ value, onChange, tone, label, monthly, yearly, save }: {
  value: Period
  onChange: (period: Period) => void
  tone: Tone
  /** The group's name: "Billing period". */
  label: string
  monthly: string
  yearly: string
  /** Beside Yearly: "Save 15%". */
  save: string
}) {
  const frame = tone === 'dark' ? 'border-white/10 bg-slate-950/60' : 'border-hx-0e1a24/20 bg-hx-eaeef2'
  const on = tone === 'dark' ? 'bg-blue-500 text-on-fill' : 'bg-hx-0e1a24 text-hx-f4f6f8'
  const off = tone === 'dark' ? 'text-slate-300 hover:text-white' : 'text-hx-1b2a34'
  return (
    <div role="group" aria-label={label} data-period={value} className={`inline-flex rounded-lg border p-0.5 text-sm ${frame}`}>
      {(['MONTHLY', 'YEARLY'] as const).map(period => (
        <button key={period} type="button" aria-pressed={value === period} onClick={() => onChange(period)}
          className={`min-h-9 rounded-md px-3 font-medium transition-colors ${value === period ? on : off}`}>
          {period === 'MONTHLY' ? monthly : `${yearly} · ${save}`}
        </button>
      ))}
    </div>
  )
}

/**
 * Under a product's sign-up card: what it costs after the trial and, on request, its three packages. Closed until
 * asked for (owner 2026-11-03: the sign-up itself stays one card in two steps; 2026-12-04: the packages are one press
 * away). `?packages=1` opens it from the first paint.
 */
export function ProductPackages({ product, brand, plans, trialDays, discountPercent = 15, startOpen = false, currency }: {
  currency?: PlanCurrency
  product: SignupProduct
  brand: string
  /** The catalogue; null while it is being read. */
  plans: ModulePlan[] | null
  trialDays: number
  discountPercent?: number
  startOpen?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(startOpen)
  const [period, setPeriod] = useState<Period>('MONTHLY')
  const panel = useId()
  const words = packageWords(t)
  const tiers = tiersOf(plans, product)
  const from = fromPrice(tiers, i18n.language, currency)
  const shown = shownPeriod(tiers, period)

  return (
    <>
      <p className="relative z-10 mt-4 flex w-full max-w-[440px] flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-slate-400">
        {from && <span data-from-price="">{words.thenFrom(from)}</span>}
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(o => !o)}
          className="inline-flex min-h-10 items-center gap-1 font-medium text-blue-400 hover:text-blue-300">
          {open ? words.hide : words.see}
          <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </p>
      {from && <CurrencyNotice plan={tiers[0]} currency={currency} className="relative z-10 text-center text-xs text-slate-400" />}
      {open && (
        <section id={panel} data-packages={product} aria-label={words.title(brand)} className="relative z-10 mt-3 w-full max-w-4xl">
          <ProductPackageCards product={product} tiers={tiers} period={shown} onPeriod={setPeriod} discountPercent={discountPercent} loading={plans === null} currency={currency}
            marks={{ standard: words.trialMark }} />
          <p className="mt-3 text-center text-[13px] text-slate-400">{words.trialNote(trialDays)}</p>
        </section>
      )}
    </>
  )
}

/** The dark cards with their period switch: a product's packages for a visitor (the sign-up page, the list of tools). */
export function ProductPackageCards({ product, tiers, period, onPeriod, discountPercent, loading, marks, currency }: {
  currency?: PlanCurrency
  product: SignupProduct
  tiers: TierRow[]
  period: Period
  onPeriod: (period: Period) => void
  discountPercent: number
  loading: boolean
  marks?: Partial<Record<PackageKey, string>>
}) {
  const { t, i18n } = useTranslation()
  const words = packageWords(t)
  if (loading) return <div aria-hidden="true" className="h-56 animate-pulse rounded-xl bg-white/5" />
  if (tiers.length === 0) return null
  return (
    <>
      {yearlyOffered(tiers) && (
        <div className="mb-3 flex justify-center">
          <PeriodSwitch value={period} onChange={onPeriod} tone="dark" label={words.billing} monthly={words.monthly} yearly={words.yearly} save={words.save(discountPercent)} />
        </div>
      )}
      <PackageCards tone="dark" marks={marks} perMonth={words.perMonth} notIncluded={words.notIncluded}
        cards={packageCards(product, tiers, period, t, i18n.language, words.billedYearly, currency)} />
    </>
  )
}

/**
 * Under the full suite's sign-up card (owner 2026-12-07: the same look as a product's page): what it costs after the
 * trial and, on request, Starter, Growth and Enterprise. The card marked "Your trial" is the plan the trial starts on;
 * choosing another card changes it. `plans` is null while the plans are read.
 */
export function SuitePlans({ plans, value, onChange, period, onPeriod, trialDays, startOpen = false, currency }: {
  currency?: PlanCurrency
  plans: SuitePlan[] | null
  value: string
  onChange: (slug: string) => void
  period: Period
  onPeriod: (period: Period) => void
  trialDays: number
  startOpen?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(startOpen)
  const panel = useId()
  const words = packageWords(t)
  const suite = suiteWords(t)
  const list = plans ?? []
  const saving = suiteYearlySaving(list)
  const shown: Period = saving == null ? 'MONTHLY' : period
  const from = suiteFromPrice(list, i18n.language, currency)
  const chosen = list.find(plan => plan.slug === value)

  return (
    <>
      <p className="relative z-10 mt-4 flex w-full max-w-[440px] flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-slate-400">
        {from && <span data-from-price="">{words.thenFrom(from)}</span>}
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(o => !o)}
          className="inline-flex min-h-10 items-center gap-1 font-medium text-blue-400 hover:text-blue-300">
          {open ? suite.hide : suite.see}
          <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </p>
      {from && <CurrencyNotice plan={list[0]} currency={currency} className="relative z-10 text-center text-xs text-slate-400" />}
      {open && (
        <section id={panel} data-suite-plans="" aria-label={suite.title} className="relative z-10 mt-3 w-full max-w-4xl">
          {plans === null
            ? <div aria-hidden="true" className="h-56 animate-pulse rounded-xl bg-white/5" />
            : (
              <>
                {saving != null && (
                  <div className="mb-3 flex justify-center">
                    <PeriodSwitch value={shown} onChange={onPeriod} tone="dark" label={words.billing} monthly={words.monthly} yearly={words.yearly} save={words.save(saving)} />
                  </div>
                )}
                <PackageCards<string> tone="dark" perMonth={words.perMonth} notIncluded={words.notIncluded}
                  cards={suiteCards(list, shown, t, i18n.language, words.billedYearly, currency)} marks={{ [value]: words.trialMark }}
                  choose={{ name: 'suite-plan', legend: suite.legend, value, onChange }} />
                {chosen && <p className="mt-3 text-center text-[13px] text-slate-400">{suite.trialNote(trialDays, chosen.name)}</p>}
              </>
            )}
        </section>
      )}
    </>
  )
}

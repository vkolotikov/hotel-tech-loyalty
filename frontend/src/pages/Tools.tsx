import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, CalendarClock, Check, ChevronDown, Gift, MessagesSquare, PenLine, type LucideIcon } from 'lucide-react'
import { api } from '../lib/api'
import { authPath, productCopy, sharedProductWords, SIGNUP_PRODUCTS, type ModulePlan, type SignupProduct } from './productSignup'
import { fromPrice, packageWords, shownPeriod, tiersOf, type Period } from './productPackages'
import { ProductPackageCards } from './PackageCards'
import { CurrencyNotice, PlanCurrencyPicker } from './PlanCurrencyPicker'
import { usePlanCurrency } from '../hooks/usePlanCurrency'
import { DISPLAY_PRICES } from './planPrices'

const ICONS: Record<SignupProduct, LucideIcon> = { appointments: CalendarCheck, loyalty: Gift, content: PenLine, crm: MessagesSquare, time: CalendarClock }

interface Catalogue { plans: ModulePlan[]; yearly_discount_percent?: number }

/**
 * /tools (owner 2026-12-04: "we make separate tools … an option to use trial, then buy only this tool … for all these
 * tools - urls"): the five workspaces sold on their own, on one public page. Each row says what the tool is and what
 * it costs from, starts its free trial (its own sign-up page), signs in, and shows its packages on request. The prices
 * are the catalogue's (GET /v1/modules); nothing here is a price of its own.
 */
export function Tools() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState<SignupProduct | null>(null)
  const [period, setPeriod] = useState<Period>('MONTHLY')
  const panel = useId()
  const words = packageWords(t)
  const picker = usePlanCurrency()
  const shared = sharedProductWords(t)
  const catalogue = useQuery({
    queryKey: ['modules-catalogue'],
    queryFn: () => api.get<Catalogue>('/v1/modules', DISPLAY_PRICES).then(r => ({ plans: Array.isArray(r.data?.plans) ? r.data.plans : [], yearly_discount_percent: r.data?.yearly_discount_percent })),
    staleTime: 10 * 60 * 1000,
  })
  const plans = catalogue.data?.plans ?? null
  const discount = catalogue.data?.yearly_discount_percent ?? 15

  useEffect(() => {
    const before = document.title
    document.title = words.toolsTitle
    return () => { document.title = before }
  }, [words.toolsTitle])

  return (
    <div className="relative min-h-screen bg-hx-060b1e px-4 py-8 text-white sm:py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[520px] overflow-hidden">
        <div className="absolute left-1/2 top-0 h-[460px] w-[min(900px,100%)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-500/25 blur-3xl" />
      </div>
      <main className="relative z-10 mx-auto w-full max-w-4xl">
        <header className="text-center">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-blue-300">{words.toolsTitle}</p>
            <PlanCurrencyPicker {...picker} />
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{words.toolsHeading}</h1>
          <p className="mx-auto mt-3 max-w-2xl text-[15px] text-slate-400">{words.toolsSub}</p>
          <CurrencyNotice plan={plans?.find(p => p.available)} currency={picker.currency} className="mt-3 text-xs text-slate-400" />
        </header>

        <ul className="mt-8 space-y-4">
          {SIGNUP_PRODUCTS.map(product => {
            const copy = productCopy(product, t)
            const Icon = ICONS[product]
            const tiers = tiersOf(plans, product)
            const from = fromPrice(tiers, i18n.language, picker.currency)
            const trialDays = (plans ?? []).find(p => p.slug === product)?.trial_days || 7
            // The catalogue was read and does not sell this tool: no trial to start here.
            const unsold = plans !== null && tiers.length === 0
            const isOpen = open === product
            return (
              <li key={product} data-tool={product} className="rounded-2xl border border-white/10 bg-slate-900/50 p-5 sm:p-6">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-3">
                      <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-500/15 text-blue-300"><Icon size={20} /></span>
                      <div className="min-w-0">
                        <h2 className="text-lg font-semibold leading-tight">{copy.brand}</h2>
                        <p className="text-sm text-slate-400">{copy.badge}</p>
                      </div>
                    </div>
                    <ul className="mt-4 space-y-1.5 text-sm text-slate-300">
                      {copy.bullets.map(line => (
                        <li key={line} className="flex items-start gap-2"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-500" /><span>{line}</span></li>
                      ))}
                    </ul>
                  </div>
                  <div className="shrink-0 sm:w-56 sm:text-right">
                    {from && <p data-from-price="" className="text-base font-semibold">{words.from(from)}</p>}
                    <p className="text-xs text-slate-400">{unsold ? shared.unavailable(copy.brand) : words.trial(trialDays)}</p>
                    <div className="mt-3 flex flex-col gap-2">
                      {!unsold && (
                        <Link to={authPath(product, 'register')}
                          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-linear-to-br from-blue-500 to-blue-600 px-4 text-sm font-semibold text-on-fill shadow-lg shadow-blue-500/25 hover:from-blue-400 hover:to-blue-500">
                          {words.startTrial}
                        </Link>
                      )}
                      {!unsold && (
                        <button type="button" aria-expanded={isOpen} aria-controls={`${panel}-${product}`} onClick={() => setOpen(isOpen ? null : product)}
                          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-white/12 px-4 text-sm font-medium text-slate-200 hover:border-white/25 hover:text-white">
                          {isOpen ? words.hide : words.see}
                          <ChevronDown size={14} aria-hidden="true" className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                        </button>
                      )}
                      <Link to={authPath(product, 'login')} className="inline-flex min-h-10 items-center justify-center text-sm text-blue-400 hover:text-blue-300 sm:justify-end">{words.signIn}</Link>
                    </div>
                  </div>
                </div>
                {isOpen && (
                  <section id={`${panel}-${product}`} data-packages={product} aria-label={words.title(copy.brand)} className="mt-5 border-t border-white/10 pt-5">
                    <ProductPackageCards product={product} tiers={tiers} period={shownPeriod(tiers, period)} onPeriod={setPeriod} discountPercent={discount} currency={picker.currency}
                      loading={plans === null} marks={{ standard: words.trialMark }} />
                    <p className="mt-3 text-center text-[13px] text-slate-400">{words.trialNote(trialDays)}</p>
                  </section>
                )}
              </li>
            )
          })}
        </ul>

        <p className="mt-8 text-center text-sm text-slate-400">
          {shared.fullSuite}{' '}
          <Link to="/register" className="font-medium text-blue-400 hover:text-blue-300">{shared.seePlans}</Link>
        </p>
      </main>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, CreditCard, LayoutList, Plus, Repeat } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { moduleHome, openTrialEnd } from '../workspace/lib/landing'
import { formatMonthly, PACKAGE_NAMES, type PackageKey } from './productSignup'
import { packageCards, packageWords, type Period } from './productPackages'
import { PackageCards } from './PackageCards'
import { useCheckoutConfirmation } from './useCheckoutConfirmation'
import { useSubscriptionAccount } from './useSubscriptionAccount'
import { AccountError, SubscriptionDetails } from './SubscriptionDetails'
import { SubscribePanel } from './AccountSubscribe'
import { CurrencyNotice, PlanCurrencyPicker } from './PlanCurrencyPicker'
import { usePlanCurrency } from '../hooks/usePlanCurrency'
import { amounts, billingLabel, DISPLAY_PRICES } from './planPrices'
import {
  canChangePackage, canRemove, firstPick, optionCards, orderedProducts, PRODUCT_HOME, planAction, planName,
  planStatus, productAction, productName, subscribeStartsOpen, trialNoticeIsStale, wantsSubscribe, type ModuleKey, type ModulesState, type ProductRow,
} from './accountProducts'

type Panel = { kind: 'add' | 'change' | 'remove'; module: ModuleKey } | null

/**
 * Plan & products (owner 2026-11-02). An organisation that bought HexaTech Loyalty, Content or Appointments on its
 * own sees here what its plan holds and in which package (Lite, Standard, Pro), adds a product, moves one to another
 * package or takes one off, and pays monthly or yearly (15 % less a month) or manages its card — the workspaces have
 * no full admin's Billing. Outside every workspace and outside the subscription check, so a plan that ended can still
 * be started again. Every figure is the server's.
 *
 * Since 2026-12-04 the packages are shown before one is chosen (what Lite, Standard and Pro cost and include), a
 * trial is paid for in the package picked there — also after it ended, when only Standard could be had — and
 * `?subscribe=1` (a workspace's trial notice, billing's "Choose a plan") opens that choice at once.
 */
export function AccountProducts() {
  const { t, i18n } = useTranslation()
  const picker = usePlanCurrency()
  const { token, user } = useAuthStore()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const [panel, setPanel] = useState<Panel>(null)
  const [pick, setPick] = useState<PackageKey | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // Back from Stripe (?success=1 / ?canceled=1): said once, until the next action says something else.
  const [returnShown, setReturnShown] = useState(true)
  // The packages with the way to pay: opened by its button, by ?subscribe=1, and always for a plan that ended.
  const [asked] = useState(() => wantsSubscribe(params.toString()))
  const [subscribe, setSubscribe] = useState<boolean | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const query = useQuery({
    queryKey: ['account-products'],
    queryFn: () => api.get<ModulesState>('/v1/auth/modules', DISPLAY_PRICES).then(r => r.data),
    enabled: Boolean(token) && user?.user_type === 'staff',
  })

  const source = query.data?.subscription
  const details = useSubscriptionAccount(!!token && !!query.data?.on_modules && !!query.data.can_manage && !query.isFetching,
    [source?.status, source?.plan_slug, source?.card_on_file, source?.cancel_at_period_end].join('/'))

  const names: Record<ModuleKey, string> = { appointments: 'HexaTech Appointments', loyalty: 'HexaTech Loyalty', content: 'HexaTech Content', crm: 'HexaTech CRM', time: 'HexaTech Time Planner' }
  const blurbs: Record<ModuleKey, string> = {
    appointments: t('account.products.blurb.appointments', 'Calendar, online booking and client records'),
    loyalty: t('account.products.blurb.loyalty', 'Points, tiers, rewards, a member app and campaigns'),
    content: t('account.products.blurb.content', 'AI social media planner: ideas, captions, images and a calendar'),
    crm: t('account.products.blurb.crm', 'AI website chat, live inbox, leads, pipeline and tasks'),
    time: t('account.products.blurb.time', 'AI day planner for the team: plans, reviews, voice capture'),
  }

  const refresh = useCallback(async () => {
    const { data } = await api.post<ModulesState>('/v1/auth/modules/refresh', {}, { ...DISPLAY_PRICES, timeout: 15_000 })
    if (!mounted.current) return null
    queryClient.setQueryData(['account-products'], data)
    void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
    void queryClient.invalidateQueries({ queryKey: ['subscription-status'] })
    return { status: data.subscription.status, reference: data.subscription.checkout_reference }
  }, [queryClient])
  const { result, waiting, retry } = useCheckoutConfirmation(refresh, Boolean(token))

  // The plan as read now is paid for (or its card saved) while this device's sign-in answer still carries the trial's
  // end: read that answer again, once, so the workspaces stop saying the trial is still to be paid for.
  const stale = trialNoticeIsStale(query.data, openTrialEnd(user))
  useEffect(() => {
    if (!stale) return
    void api.get('/v1/auth/me').then(r => r.data).catch(() => null).then(me => {
      if (me && mounted.current) useAuthStore.setState(s => ({ user: s.user ? { ...s.user, ...me, id: s.user.id } : s.user }))
    })
  }, [stale])

  if (!token) return <Navigate to={`/login?redirect=${encodeURIComponent('/account/products')}`} replace />
  if (user?.user_type !== 'staff') return <Navigate to="/portal" replace />

  const account = details.account
  const contract = account?.subscription
  const state = query.data && details.denied ? { ...query.data, can_manage: false } : query.data
  const yearly = (contract?.interval ?? state?.subscription.billing_interval) === 'YEARLY'
  const currentPrice = state?.plan && amounts(state.plan, picker.currency)
  const home = moduleHome(user) ?? '/'
  const money = (amount: number | null | undefined, currency?: string) => formatMonthly(amount, currency ?? 'eur', i18n.language)
  const failure = (err: unknown) => {
    const body = (err as { response?: { data?: { message?: string; error?: string; limit?: number; count?: number; limit_key?: string } } })?.response?.data
    if (body?.error === 'over_limit' && body.limit != null && body.count != null) {
      if (body.limit_key === 'max_booking_staff') {
        return t('account.products.over_limit_booking', { limit: body.limit, count: body.count, defaultValue: 'This package allows {{limit}} team members who can be booked and you have {{count}} active. Choose a larger package, or switch some off in Setup first.' })
      }
      return body.limit_key === 'max_team_members'
        ? t('account.products.over_limit_team', { limit: body.limit, count: body.count, defaultValue: 'This package allows {{limit}} team members and you have {{count}} active. Choose a larger package, or switch some off first.' })
        : t('account.products.over_limit_members', { limit: body.limit, count: body.count, defaultValue: 'This package allows {{limit}} members and you have {{count}}. Choose a larger package.' })
    }
    return body?.message || t('account.products.failed', 'That did not work. Nothing was changed. Please try again.')
  }
  const returnNotice = !returnShown ? ''
    : result === 'saved' ? t('account.products.card_confirmed')
    : result === 'active' ? t('account.products.plan_confirmed')
    : result === 'canceled' ? t('account.products.canceled', 'Checkout was cancelled. Nothing was charged.') : ''
  const shownNotice = notice || returnNotice
  const begin = (what: string) => { setBusy(what); setError(''); setNotice(''); setReturnShown(false) }

  const open = (kind: 'add' | 'change' | 'remove', row: ProductRow) => {
    setPanel({ kind, module: row.key })
    // Adding starts on Standard (or the first that can be had); a package change waits for an explicit choice.
    setPick(kind === 'add' ? firstPick(row.options ?? []) : null)
    setError('')
  }

  const change = async (kind: 'add' | 'change' | 'remove', module: ModuleKey, pkg: PackageKey | null) => {
    begin(module)
    try {
      const path = kind === 'add' ? '/v1/auth/modules/add' : kind === 'change' ? '/v1/auth/modules/package' : '/v1/auth/modules/remove'
      const { data } = await api.post<ModulesState & { charged?: string }>(path, kind === 'remove' ? { module } : { module, package: pkg }, DISPLAY_PRICES)
      queryClient.setQueryData(['account-products'], data)
      void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
      // The sign-in answer changes too: a workspace added or taken away shows without signing in again.
      const me = await api.get('/v1/auth/me').then(r => r.data).catch(() => null)
      if (me) useAuthStore.setState(s => ({ user: s.user ? { ...s.user, ...me, id: s.user.id } : s.user }))
      const product = productName(module, names, kind === 'remove' ? null : pkg, PACKAGE_NAMES)
      setNotice(kind === 'remove'
        ? t('account.products.removed', { product: names[module], defaultValue: '{{product}} is off your plan. Its data is kept if you add it again.' })
        : data.charged === 'prorated'
          ? t('account.products.changed_paid', { product, defaultValue: 'Done: {{product}}. Your next invoice settles the difference for the rest of this period.' })
          : kind === 'add'
            ? t('account.products.added_trial', { product, defaultValue: '{{product}} is added and ready to use.' })
            : t('account.products.changed_trial', { product, defaultValue: 'Done: {{product}}.' }))
      setPanel(null)
    } catch (err) {
      setError(failure(err))
    } finally {
      setBusy(null)
    }
  }

  // Paying names the period and the packages picked; the server prices them (never an amount from here).
  const pay = async (action: 'activate' | 'portal' | 'restart', interval?: Period, packages?: Partial<Record<ModuleKey, PackageKey>>) => {
    begin(action === 'portal' ? 'portal:' : 'subscribe')
    try {
      const { data } = await api.post(action === 'portal' ? '/v1/auth/modules/portal' : '/v1/auth/modules/activate', action === 'portal' ? {} : { interval, packages }, DISPLAY_PRICES)
      const url = data?.checkoutUrl ?? data?.portalUrl
      if (url) { window.location.assign(url); return }
      if (!data?.started || !data?.modules) { setError(t('account.products.unconfirmed')); return }
      queryClient.setQueryData(['account-products'], data)
      void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
      setNotice(t('account.products.restarted', 'Your plan has started again.'))
    } catch (err) {
      setError(failure(err))
    } finally {
      setBusy(null)
    }
  }

  const status = state ? planStatus(state) : null
  const requested = state ? planAction(state) : null
  const action = requested === 'activate' && contract?.linked ? 'portal' : requested
  const trialDate = state?.subscription.trial_end ? new Date(state.subscription.trial_end).toLocaleDateString(i18n.language) : '—'
  const statusLine = !state || !status ? ''
    : state.subscription.cancel_at_period_end && state.subscription.period_end
      ? t('account.products.ending', { date: new Date(state.subscription.period_end).toLocaleDateString(i18n.language) })
    : status === 'paused' ? t('account.products.paused')
    : status === 'trial'
    ? state.subscription.card_on_file === true
      ? t('account.products.status.trial_card', { date: trialDate, defaultValue: 'Free trial until {{date}}. Your card is saved: the first payment is taken then.' })
      : t('account.products.status.trial', { date: trialDate, defaultValue: 'Free trial until {{date}}' })
    : status === 'active' ? t('account.products.status.active', 'Active')
    : status === 'overdue' ? t('account.products.status.overdue', 'Payment overdue: update your card to keep access')
    : t('account.products.status.ended', 'Ended: start your plan again to use your workspace')
  const save = t('auth.product.save', { percent: state?.yearly_discount_percent ?? 15, defaultValue: 'Save {{percent}}%' })
  const BUTTON = 'inline-flex min-h-10 items-center gap-2 rounded-lg bg-hx-0e1a24 px-4 text-sm font-medium text-hx-f4f6f8 disabled:opacity-60'
  const QUIET = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-hx-0e1a24/20 px-3 text-sm font-medium disabled:opacity-60'

  const words = packageWords(t)
  const ending = (state?.subscription.cancel_at_period_end || contract?.ending) && status !== 'ended'
  const canPay = !waiting && !ending && (action === 'activate' || action === 'restart')
  // While the payment just made is being confirmed, nothing offers to pay again.
  const subscribeOpen = !waiting && !ending && (subscribe ?? (state ? subscribeStartsOpen(state, asked) : false))

  const actions = !waiting && (
    <>
      {action === 'portal' && (
        <button type="button" onClick={() => pay('portal')} disabled={busy !== null} className={BUTTON}>
          <CreditCard size={16} aria-hidden="true" />{busy === 'portal:' ? t('account.products.working', 'One moment…') : contract || ending || status === 'overdue' ? t('account.products.manage_billing') : t('account.products.portal', 'Card and invoices')}
        </button>
      )}

      {!subscribeOpen && !ending && status !== 'overdue' && status !== 'paused' && (
        <button type="button" data-subscribe-open="" aria-expanded={false} onClick={() => { setSubscribe(true); setError('') }} disabled={busy !== null} className={canPay ? BUTTON : QUIET}>
          {canPay ? <CreditCard size={16} aria-hidden="true" /> : <LayoutList size={16} aria-hidden="true" />}
          {canPay ? t('account.products.subscribe.open', 'Choose package and subscribe') : words.see}
        </button>
      )}
    </>
  )

  return (
    <main className="min-h-screen bg-hx-eaeef2 text-hx-1b2a34">
      <header className="bg-hx-0e1a24 px-5 py-8 text-hx-f4f6f8 sm:px-8">
        <div className="mx-auto max-w-3xl">
          <Link to={home} className="inline-flex min-h-10 items-center gap-2 rounded-sm text-sm text-hx-c1cdd4 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white">
            <ArrowLeft size={16} aria-hidden="true" /> {t('account.products.back', 'Back to your workspace')}
          </Link>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('account.products.title', 'Plan & products')}</h1>
            {state?.on_modules && <PlanCurrencyPicker {...picker} />}
          </div>
          <p className="mt-2 wrap-break-word text-sm text-hx-c1cdd4">{state?.organization.name ?? user.email}</p>
          {state?.on_modules && <Link to="/account/team" className="mt-3 inline-flex min-h-10 items-center text-sm text-hx-c1cdd4 underline hover:text-white">{t('account.team.title', 'Team')}</Link>}
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-0 sm:py-8">
        {waiting && <div role="status" data-confirming="" className="rounded-lg bg-hx-f4f6f8 px-4 py-3 text-sm">
          {result === 'checking' ? t('account.products.confirming') : <>
            <p>{t('account.products.unconfirmed')}</p>
            <button type="button" className={QUIET + ' mt-3'} onClick={retry}>{t('account.products.check_again')}</button>
          </>}
        </div>}
        {shownNotice && <p role="status" className="rounded-lg border border-green-600/30 bg-green-600/10 px-4 py-3 text-sm text-green-800">{shownNotice}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-600/30 bg-red-600/10 px-4 py-3 text-sm text-red-800">{error}</p>}

        {query.isLoading && <div className="h-40 animate-pulse rounded-xl bg-hx-f4f6f8" />}
        {query.isError && <p role="alert" className="rounded-lg bg-hx-f4f6f8 px-4 py-3 text-sm">{failure(query.error)}</p>}

        {state && !state.on_modules && (
          <section className="rounded-xl bg-hx-f4f6f8 p-5 shadow-sm">
            <h2 className="text-lg font-semibold">{t('account.products.everything_title', 'Your plan includes every product')}</h2>
            <p className="mt-1 text-sm text-hx-54626e">{t('account.products.everything_body', 'Plan changes, your card and invoices are in Billing in the full admin.')}</p>
            <Link to="/billing" className={`mt-4 ${BUTTON}`}>{t('account.products.open_billing', 'Open Billing')}</Link>
          </section>
        )}

        {state && state.on_modules && (
          <>
            <section data-plan="" className="rounded-xl bg-hx-f4f6f8 p-5 shadow-sm">
              {account && contract && !waiting ? (
                <SubscriptionDetails key={contract.id} account={account} busy={busy !== null}
                  currencyNotice={<CurrencyNotice plan={state.plan} currency={picker.currency} className="mt-1" />}
                  onBusy={saving => { setBusy(saving ? 'renewal' : null); if (saving) { setPanel(null); setSubscribe(null) } }}>
                  {actions}
                </SubscriptionDetails>
              ) : <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium uppercase tracking-wide text-hx-54626e">{t('account.products.your_plan', 'Your plan')}</div>
                    <h2 className="mt-1 text-lg font-semibold">{planName(state.packages, names, PACKAGE_NAMES)}</h2>
                    <p className="mt-1 text-sm text-hx-54626e">{statusLine}</p>
                  </div>
                  {currentPrice && currentPrice.monthly_amount != null && (
                    <div className="text-right">
                      <div><span className="text-2xl font-bold">{money(yearly ? currentPrice.yearly_amount : currentPrice.monthly_amount, currentPrice.currency)}</span><span className="ml-1 text-sm text-hx-54626e">{yearly ? t('account.billing.year') : t('account.products.per_month', 'a month')}</span></div>
                      {!yearly && currentPrice.yearly_amount != null && (
                        <div className="text-xs text-hx-54626e">{t('account.products.or_yearly', { price: money(currentPrice.yearly_amount, currentPrice.currency), save, defaultValue: 'or {{price}} a year ({{save}})' })}</div>
                      )}
                      <CurrencyNotice plan={state.plan} currency={picker.currency} className="mt-1 text-xs text-hx-54626e" />
                    </div>
                  )}
                </div>
                <AccountError query={details} />
                <div className="mt-4 flex flex-wrap gap-2">{actions}</div>
              </>}
              {subscribeOpen && (
                <SubscribePanel state={state} names={names} currency={picker.currency} canPay={canPay} busy={busy !== null} working={busy === 'subscribe'}
                  onPay={(interval, packages) => { if (action === 'activate' || action === 'restart') void pay(action, interval, packages) }}
                  onClose={action === 'restart' ? undefined : () => setSubscribe(false)} />
              )}
              {!state.can_manage && <p className="mt-3 text-xs text-hx-54626e">{t('account.products.managers_only', 'Only an owner or a manager can change the plan.')}</p>}
            </section>

            <section aria-labelledby="products-heading" className="space-y-3">
              <h2 id="products-heading" className="text-base font-semibold">{t('account.products.products', 'Products')}</h2>
              {orderedProducts(state.products).map((row: ProductRow) => {
                const what = productAction(row, state)
                const options = row.options ?? []
                const cheapest = options.filter(o => o.available).map(o => amounts(o, picker.currency))
                  .filter(o => o.extra_monthly_amount != null).sort((a, b) => a.extra_monthly_amount! - b.extra_monthly_amount!)[0]
                const valid = (option: typeof options[number]) => option.available && (yearly ? option.yearly_amount : option.monthly_amount) != null
                const remaining = state.products.filter(p => p.held && p.key !== row.key)
                const single = remaining.length === 1 ? remaining[0] : null
                const afterRemoval = single?.tiers?.find(tier => tier.package === single.package)
                const isOpen = state.can_manage && !waiting && !ending && (status === 'trial' || status === 'active') && panel?.module === row.key
                return (
                  <article key={row.key} data-product={row.key} className="rounded-xl bg-hx-f4f6f8 p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-semibold">{productName(row.key, names, row.held ? row.package : null, PACKAGE_NAMES)}</h3>
                        <p className="mt-0.5 text-sm text-hx-54626e">{blurbs[row.key]}</p>
                        {row.held && row.package && <p className="mt-1 text-xs text-hx-54626e">{t('account.products.package', { name: PACKAGE_NAMES[row.package], defaultValue: 'Package: {{name}}' })}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {what === 'open' && (
                          <>
                            <span className="inline-flex items-center gap-1 text-sm text-green-800"><Check size={16} aria-hidden="true" />{t('account.products.included', 'In your plan')}</span>
                            <Link to={PRODUCT_HOME[row.key]} className={QUIET}>{t('account.products.open', 'Open')}</Link>
                            {!waiting && !ending && canChangePackage(row, state) && !isOpen && (
                              <button type="button" onClick={() => open('change', row)} disabled={busy !== null} className={QUIET}><Repeat size={16} aria-hidden="true" />{t('account.products.change_package', 'Change package')}</button>
                            )}
                            {!waiting && !ending && canRemove(row, state) && !isOpen && (
                              <button type="button" onClick={() => open('remove', row)} disabled={busy !== null} className={QUIET}>{t('account.products.remove', 'Remove')}</button>
                            )}
                          </>
                        )}
                        {!waiting && !ending && what === 'add' && !isOpen && (
                          <button type="button" onClick={() => open('add', row)} disabled={busy !== null} className={BUTTON}>
                            <Plus size={16} aria-hidden="true" />{!yearly && cheapest != null ? t('account.products.add_from', { price: money(cheapest.extra_monthly_amount, cheapest.currency), defaultValue: 'Add from {{price}} a month' }) : t('account.products.add', 'Add')}
                          </button>
                        )}
                        {what === 'ask' && <span className="text-sm text-hx-54626e">{t('account.products.ask', 'Ask an owner or a manager to add it')}</span>}
                        {what === 'inactive' && status === 'ended' && <span className="text-sm text-hx-54626e">{t('account.products.inactive', 'Start your plan again first, then add it')}</span>}
                        {what === 'unavailable' && <a className="text-sm text-hx-54626e underline" href="mailto:support@hotel-tech.ai">{t('account.products.unavailable', 'Not available online yet. Contact HexaTech to add it.')}</a>}
                      </div>
                    </div>

                    {isOpen && panel && (panel.kind === 'add' || panel.kind === 'change') && (
                      <div className="mt-4 rounded-lg border border-hx-0e1a24/15 bg-hx-eaeef2 p-4" data-panel={panel.kind}>
                        {/* Each package with what it includes and what the plan's price changes by (the server's difference). */}
                        <p className="mb-2 text-sm font-medium">{panel.kind === 'add' ? t('account.products.choose_add', { product: names[row.key], defaultValue: 'Add {{product}} in which package?' }) : t('account.products.choose_change', 'Move to which package?')}</p>
                        {yearly && <p className="mb-2 text-sm">{t('account.billing.yearlyTotals')}</p>}
                        <PackageCards tone="light" perMonth={yearly ? t('account.billing.year') : words.perMonth} notIncluded={words.notIncluded}
                          cards={optionCards(options, packageCards(row.key, row.tiers ?? [], yearly ? 'YEARLY' : 'MONTHLY', t, i18n.language, words.billedYearly), i18n.language, picker.currency)
                            .map((card, i) => {
                              if (!yearly) return card
                              const shown = amounts(options[i], picker.currency)
                              return { ...card, price: money(shown.yearly_amount, shown.currency) }
                            })}
                          choose={{
                            name: `package-${row.key}`,
                            legend: panel.kind === 'add' ? t('account.products.choose_add', { product: names[row.key], defaultValue: 'Add {{product}} in which package?' }) : t('account.products.choose_change', 'Move to which package?'),
                            value: pick,
                            onChange: setPick,
                            unavailable: Object.fromEntries(options.filter(o => !valid(o)).map(o => [o.package, t('account.products.not_online', 'not online yet')])),
                            disabled: busy !== null,
                          }} />
                        {pick && (() => {
                          const chosen = options.find(o => o.package === pick)
                          const next = { ...state.packages, [row.key]: pick }
                          if (!chosen || !valid(chosen)) return null
                          return (
                            <div className="mt-3 text-sm">
                              <p>{t('account.billing.newPlan', { plan: planName(next, names, PACKAGE_NAMES) })}</p>
                              <p className="font-semibold">{billingLabel(chosen, yearly, t, i18n.language)}</p>
                            </div>
                          )
                        })()}
                        <p className="mt-1 text-xs text-hx-54626e">
                          {status === 'trial' && (contract?.linked || state.subscription.card_on_file)
                            ? t('account.billing.trialChange')
                            : status === 'trial'
                            ? t('account.products.confirm_trial', 'It is included in your free trial; you pay the new price once you activate.')
                            : t('account.products.confirm_paid_any', 'You pay or are credited only the difference for the rest of this period, on your next invoice.')}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" onClick={() => change(panel.kind, row.key, pick)} disabled={busy !== null || !options.some(o => o.package === pick && valid(o))} className={BUTTON}>
                            {busy === row.key ? t('account.products.working', 'One moment…') : t('account.products.confirm_button', 'Confirm')}
                          </button>
                          <button type="button" onClick={() => setPanel(null)} disabled={busy !== null} className={QUIET}>{t('account.products.cancel', 'Not now')}</button>
                        </div>
                      </div>
                    )}

                    {isOpen && panel?.kind === 'remove' && (
                      <div className="mt-4 rounded-lg border border-red-600/30 bg-red-600/5 p-4" data-panel="remove">
                        <p className="text-sm">{t('account.products.confirm_remove', { product: names[row.key], defaultValue: 'Remove {{product}}? Your team loses its workspace at once. Nothing is deleted: add it again and everything is there.' })}</p>
                        {afterRemoval && <p className="mt-2 text-sm font-semibold">{billingLabel(afterRemoval, yearly, t, i18n.language)}</p>}
                        {status === 'active' && <p className="mt-1 text-xs">{t('account.products.confirm_paid_any')}</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" onClick={() => change('remove', row.key, null)} disabled={busy !== null} className={BUTTON}>
                            {busy === row.key ? t('account.products.working', 'One moment…') : t('account.products.confirm_remove_button', { product: names[row.key], defaultValue: 'Remove {{product}}' })}
                          </button>
                          <button type="button" onClick={() => setPanel(null)} disabled={busy !== null} className={QUIET}>{t('account.products.cancel', 'Not now')}</button>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          </>
        )}
      </div>
    </main>
  )
}

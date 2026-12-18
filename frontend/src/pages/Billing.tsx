import { useState, useCallback } from 'react'
import { useCheckoutConfirmation } from './useCheckoutConfirmation'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CreditCard, Check, ArrowRight, X,
  AlertTriangle, Crown, Loader2, Zap, ExternalLink,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../lib/api'
import { useSubscription } from '../hooks/useSubscription'
import { logoutAndRedirect } from '../lib/logout'
import { ALL_FEATURES, PLAN_FEATURES } from '../lib/planFeatures'
import { CurrencyNotice, PlanCurrencyPicker } from './PlanCurrencyPicker'
import { usePlanCurrency } from '../hooks/usePlanCurrency'
import { billingLabel, cardPrice, DISPLAY_PRICES } from './planPrices'
import { packageWords, type SuitePlan } from './productPackages'
import { useSubscriptionAccount } from './useSubscriptionAccount'
import { AccountError, SubscriptionDetails } from './SubscriptionDetails'

interface PlanData extends SuitePlan {
  id: string
  description: string
  trialDays: number
}

type BillingInterval = 'monthly' | 'yearly'

export function Billing() {
  const { data: sub, status: accessStatus } = useSubscription()
  const isSuperAdmin = !!sub?.isSuperAdmin
  const details = useSubscriptionAccount(!!sub && !isSuperAdmin && accessStatus !== 'LOCAL' && sub.billingAvailable !== false,
    [accessStatus, sub?.plan?.slug, sub?.cancelAtPeriodEnd, sub?.providerLinked].join('/'))
  const account = details.account
  const contract = account?.subscription
  const status = accessStatus === 'EXPIRED' && contract?.status === 'TRIALING' ? accessStatus : contract?.status ?? accessStatus
  const ending = !!(contract?.ending || sub?.cancelAtPeriodEnd) && ['ACTIVE', 'TRIALING'].includes(status)
  const linked = contract?.linked ?? sub?.providerLinked
  const [renewing, setRenewing] = useState(false)
  const [review, setReview] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const [choice, setBillingInterval] = useState<BillingInterval | null>(null)
  const billingInterval = choice ?? ((contract?.interval ?? sub?.billingInterval) === 'YEARLY' ? 'yearly' : 'monthly')
  const { t, i18n } = useTranslation()
  const words = packageWords(t)
  const picker = usePlanCurrency()
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null)
  const [activateLoading, setActivateLoading] = useState(false)
  const [portalLoading, setPortalLoading] = useState(false)
  // Set when a billing action (checkout / activate / portal) fails — e.g. the
  // workspace was removed on the SaaS platform or its trial ended with no live
  // subscription, so there's nothing to bill here. Surfaces a persistent escape
  // (sign out + switch workspace) instead of a dead button + transient toast.
  const [billingError, setBillingError] = useState<string | null>(null)

  const { data: plans = [], isLoading: plansLoading, refetch } = useQuery({
    queryKey: ['billing-plans'],
    queryFn: () => api.get<{ plans: PlanData[] }>('/v1/plans', DISPLAY_PRICES)
      .then(({ data }) => {
        if (!Array.isArray(data?.plans) || !data.plans.length) throw new Error('Prices unavailable')
        return data.plans
      }),
    staleTime: 10 * 60 * 1000,
    retry: 1,
  })

  const refresh = useCallback(async () => {
    const { data } = await api.post('/v1/auth/billing/refresh', {}, { timeout: 15_000 })
    await queryClient.invalidateQueries({ queryKey: ['subscription-status'] })
    void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
    const subscription = data.subscription
    return { status: subscription?.status, reference: subscription?.checkoutReference }
  }, [queryClient])
  const { result, waiting, retry } = useCheckoutConfirmation(refresh)
  const recovering = ['PAST_DUE', 'PAST_DUE_GRACE', 'UNPAID', 'PAUSED'].includes(status)
  const trialNeedsCard = status === 'TRIALING' && !linked && !ending
  const busy = waiting || renewing || !!checkoutLoading || activateLoading || portalLoading
  const blocked = busy || recovering || ending || details.denied || !sub || details.isLoading

  // Switch plan / start trial — backend auto-registers on SaaS if needed
  const handleCheckout = async (planSlug: string) => {
    if (blocked) return
    setCheckoutLoading(planSlug)
    try {
      const { data } = await api.post('/v1/auth/billing/checkout', {
        plan_slug: planSlug,
        interval: billingInterval === 'yearly' ? 'YEARLY' : 'MONTHLY',
      })

      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)
        return
      }

      if (data.success) {
        toast.success('Plan updated!')
        setReview(null)
        void queryClient.invalidateQueries({ queryKey: ['subscription-status'] })
        void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error || 'Checkout failed. Please try again.'
      toast.error(msg)
      setBillingError(msg)
    } finally {
      setCheckoutLoading(null)
    }
  }

  // Activate subscription — convert trial to paid via Stripe (backend auto-registers on SaaS)
  const handleActivate = async (planSlug?: string) => {
    if (blocked || !trialNeedsCard) return
    setActivateLoading(true)
    try {
      const { data } = await api.post('/v1/auth/billing/activate', {
        interval: billingInterval === 'yearly' ? 'YEARLY' : 'MONTHLY',
        plan_slug: planSlug || sub?.plan?.slug || undefined,
      })

      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)
        return
      }

      if (data.success) {
        toast.success('Subscription activated!')
        setReview(null)
        void queryClient.invalidateQueries({ queryKey: ['subscription-status'] })
        void queryClient.invalidateQueries({ queryKey: ['subscription-account'] })
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error || 'Activation failed. Please try again.'
      toast.error(msg)
      setBillingError(msg)
    } finally {
      setActivateLoading(false)
    }
  }

  const handlePortal = async () => {
    setPortalLoading(true)
    try {
      const { data } = await api.post('/v1/auth/billing/portal')
      if (data.portalUrl) {
        window.location.assign(data.portalUrl)
        return
      }
      toast.error('Billing portal is not available')
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error || 'Could not open billing portal'
      toast.error(msg)
      setBillingError(msg)
    } finally {
      setPortalLoading(false)
    }
  }

  const yearly = billingInterval === 'yearly'
  const currentSlug = contract?.slug ?? sub?.plan?.slug ?? null
  const currentPlan = plans.find(plan => plan.slug === currentSlug)
  const chargeFor = (plan: PlanData) => yearly && !plan.yearlyAmount ? null : billingLabel(plan, yearly, t, i18n.language)
  const currentCharge = currentPlan && chargeFor(currentPlan)
  const getYearlySaving = (plan: PlanData) => {
    const monthly = plan.monthlyAmount * 12
    if (!plan.yearlyAmount || plan.yearlyAmount >= monthly) return 0
    return Math.round(((monthly - plan.yearlyAmount) / monthly) * 100)
  }

  const isLocal = status === 'LOCAL'
  const ended = status === 'CANCELED' || status === 'EXPIRED'
  const isNoPlan = status === 'NO_PLAN' || ended
  const isLoadingSub = status === 'LOADING'
  const primary = 'inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-500 disabled:opacity-50'
  const actions = !details.denied && !waiting && !isLocal && !isSuperAdmin && <>
    {trialNeedsCard && currentPlan && currentCharge && (
      <button type="button" className={primary} onClick={() => handleActivate(currentPlan.slug)} disabled={blocked}>
        <CreditCard size={16} aria-hidden="true" /> Subscribe Now · {currentCharge}
      </button>
    )}
    {ended && currentPlan && currentCharge && <button type="button" className={primary} disabled={blocked}
      onClick={() => handleCheckout(currentPlan.slug)}>Restart Subscription · {currentCharge}</button>}
    {((linked && !ended) || recovering || status === 'ACTIVE') && (
      <button type="button" onClick={handlePortal} disabled={busy} className={primary}>
        {portalLoading ? <Loader2 size={16} className="animate-spin" /> : <ExternalLink size={16} />} Manage Billing
      </button>
    )}
    {!ending && !recovering && <a className="underline underline-offset-4" href="#plans">Compare plans</a>}
  </>

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Billing & Subscription</h1>
          <p className="text-sm text-t-secondary mt-0.5">Review your payments, change plans and manage renewal.</p>
        </div>
        {!isSuperAdmin && <PlanCurrencyPicker {...picker} />}
      </div>

      {billingError && (
        <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="text-orange-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-bold text-white">Billing couldn't open for this workspace</h3>
              <p className="text-xs text-gray-300 mt-1">{billingError}</p>
              <p className="text-xs text-gray-400 mt-2 leading-relaxed">
                If this workspace was removed, or its trial ended without an active subscription, it can't be
                billed here. Sign out and switch to your active workspace — or ask the workspace owner to manage
                the subscription.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button onClick={() => { void logoutAndRedirect() }}
                  className="px-3 py-1.5 rounded-md bg-primary-500 hover:bg-primary-400 text-on-primary text-xs font-semibold">
                  Sign out &amp; switch workspace
                </button>
                <button onClick={() => setBillingError(null)}
                  className="px-3 py-1.5 rounded-md border border-dark-border text-gray-300 hover:text-white text-xs">
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {result && <div role="status" className="rounded-xl border border-dark-border bg-dark-surface p-4 text-sm">
        {result === 'checking' && t('account.products.confirming')}
        {result === 'active' && t('account.products.plan_confirmed')}
        {result === 'saved' && t('account.products.card_confirmed')}
        {result === 'canceled' && t('account.products.canceled')}
        {result === 'pending' && <><p>{t('account.products.unconfirmed')}</p>
          <button type="button" className="mt-2 underline" onClick={retry}>{t('account.products.check_again')}</button></>}
      </div>}

      <section className="rounded-xl border border-dark-border bg-dark-surface p-5 text-white">
        {isLoadingSub ? (
          <p role="status" className="text-sm text-t-secondary">Loading subscription…</p>
        ) : isSuperAdmin ? (
          <div className="flex items-center gap-3 text-sm"><Crown size={20} /> Super Admin · Full access. No subscription required.</div>
        ) : isLocal ? (
          <p className="text-sm text-t-secondary">Subscription data is unavailable in development mode.</p>
        ) : account && contract && !waiting ? (
          <SubscriptionDetails key={contract.id} account={account} suite busy={busy} onBusy={setRenewing}
            currencyNotice={<CurrencyNotice plan={currentPlan} currency={picker.currency} className="mt-1" />}>
            {actions}
          </SubscriptionDetails>
        ) : (
          <>
            <h2 className="font-semibold">{sub?.plan?.name || (sub ? 'Your subscription' : 'Subscription unavailable')}</h2>
            <p className="mt-1 text-sm text-t-secondary" role="status">
              {!sub ? 'Refresh this page to load your subscription.' : details.isLoading ? 'Checking billing details…'
                : ended ? 'Choose a plan to restart your subscription. Checkout will show the amount due today.'
                : isNoPlan ? 'Choose a plan below to get started.'
                : ending ? 'Automatic renewal is off.'
                : recovering ? 'Check your latest invoice and payment method.'
                : status === 'TRIALING' ? 'Free trial' : status === 'ACTIVE' ? 'Active' : 'Check your subscription status.'}
            </p>
            <AccountError query={details} />
            {!details.isLoading && sub && <div className="mt-3 flex flex-wrap items-center gap-3">{actions}</div>}
          </>
        )}
      </section>

      {/* Included Features */}
      {!isLocal && !isNoPlan && currentSlug && PLAN_FEATURES[currentSlug] && (
        <details className="rounded-xl border border-dark-border bg-dark-surface p-5">
          <summary className="cursor-pointer text-sm font-semibold text-white">What's included in your plan</summary>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ALL_FEATURES.map((f) => {
              const val = PLAN_FEATURES[currentSlug]?.[f.key]
              const included = val !== false
              const detail = typeof val === 'string' ? val : null
              if (!included) return null
              return (
                <div key={f.key} className="flex items-start gap-2 text-sm">
                  <Check size={14} className="text-green-400 shrink-0 mt-0.5" />
                  <span className="text-gray-300">{f.label}{detail ? ` — ${detail}` : ''}</span>
                </div>
              )
            })}
          </div>
        </details>
      )}

      {sub && !isSuperAdmin && !details.denied && !recovering && !waiting && !ending && !isLocal && <div id="plans" className="scroll-mt-24 rounded-xl border border-dark-border bg-dark-surface p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-t-secondary uppercase tracking-wider">
            {currentSlug ? 'Compare Plans' : 'Available Plans'}
          </h2>
          <div className="flex items-center gap-2">
            <span className={'text-xs font-medium ' + (billingInterval === 'monthly' ? 'text-white' : 'text-t-secondary')}>Monthly</span>
            <button
              aria-label={words.yearly} aria-pressed={yearly}
              disabled={busy} onClick={() => { setReview(null); setBillingInterval(yearly ? 'monthly' : 'yearly') }}
              className={'relative w-10 h-5 rounded-full transition-colors ' + (billingInterval === 'yearly' ? 'bg-primary-600' : 'bg-dark-surface3')}
            >
              <div className={'absolute left-0 top-0.5 w-4 h-4 rounded-full bg-on-fill transition-transform ' + (billingInterval === 'yearly' ? 'translate-x-5' : 'translate-x-0.5')} />
            </button>
            <span className={'text-xs font-medium ' + (billingInterval === 'yearly' ? 'text-white' : 'text-t-secondary')}>
              Yearly
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {plansLoading ? (
            <div className="col-span-full flex items-center justify-center gap-3 p-8">
              <Loader2 size={20} className="animate-spin text-primary-400" />
              <span className="text-sm text-t-secondary">Loading plans...</span>
            </div>
          ) : !plans.length ? (
            <div className="col-span-full text-sm text-t-secondary">
              {t('auth.product.currency.no_prices', 'Prices are temporarily unavailable.')}
              <button type="button" className="ml-2 underline" onClick={() => void refetch()}>Retry</button>
            </div>
          ) : (plans.map((plan) => {
            const isCurrent = currentSlug === plan.slug && !isNoPlan
            const isPopular = plan.slug === 'growth'
            const features = PLAN_FEATURES[plan.slug] || {}
            const saving = getYearlySaving(plan)
            const isLoading = checkoutLoading === plan.slug
            const charge = chargeFor(plan)
            const shown = cardPrice(plan, yearly, t, i18n.language, words.billedYearly, picker.currency)

            return (
              <div key={plan.id} className={
                'rounded-xl border p-5 relative flex flex-col ' +
                (isCurrent ? 'border-green-500/50 bg-green-500/3 ring-1 ring-green-500/20' :
                 isPopular ? 'border-primary-500/50 bg-primary-500/3' :
                 'border-dark-border bg-dark-surface2')
              }>
                {isCurrent && (
                  <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-green-500 text-black text-[9px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    Current Plan
                  </div>
                )}
                {!isCurrent && isPopular && (
                  <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-primary-500 text-on-primary text-[9px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    Most Popular
                  </div>
                )}

                <h3 className="text-white font-bold text-base">{plan.name}</h3>
                <div className="mt-2 mb-0.5">
                  <span className="text-2xl font-bold text-white">{charge ? shown.price : '—'}</span>
                  {charge && <span className="ml-1 text-xs text-t-secondary">{words.perMonth}</span>}
                  {charge && shown.note && <p className="text-xs text-t-secondary">{shown.note}</p>}
                  {charge && <CurrencyNotice plan={plan} currency={picker.currency} className="mt-1 text-xs text-t-secondary" />}
                </div>
                {billingInterval === 'yearly' && saving > 0 && (
                  <p className="text-green-400 text-[11px] font-medium mb-1">Save {saving}% vs monthly</p>
                )}
                <p className="text-t-secondary text-xs mb-4">{plan.description}</p>

                <details className="space-y-1.5 mb-4 flex-1">
                  <summary className="cursor-pointer text-sm">View features</summary>
                  {ALL_FEATURES.map((f) => {
                    const val = features[f.key]
                    const included = val !== false
                    const detail = typeof val === 'string' ? val : null
                    return (
                      <div key={f.key} className={'flex items-start gap-2 text-xs ' + (!included ? 'opacity-40' : '')}>
                        {included
                          ? <Check size={11} className="text-green-400 shrink-0 mt-0.5" />
                          : <X size={11} className="text-gray-500 shrink-0 mt-0.5" />}
                        <span className={included ? 'text-gray-300' : 'text-gray-500 line-through'}>
                          {f.label}{detail ? ` — ${detail}` : ''}
                        </span>
                      </div>
                    )
                  })}
                </details>

                {status === 'NO_PLAN' && !sub.trialAlreadyUsed && <div className="text-[11px] text-t-secondary mb-3 text-center">{plan.trialDays}-day free trial included</div>}
                <p className="mb-2 text-center text-xs font-medium text-white">{charge ?? t('auth.product.currency.no_prices', 'Prices are temporarily unavailable.')}</p>

                {isCurrent ? (
                  trialNeedsCard ? (
                    <button
                      onClick={() => handleActivate(plan.slug)}
                      disabled={blocked || !charge}
                      className="w-full py-2 rounded-lg text-center text-xs font-medium bg-primary-600 hover:bg-primary-500 text-on-primary transition-colors mt-auto inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {activateLoading ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
                      Subscribe Now
                    </button>
                  ) : (
                    linked && billingInterval !== (contract?.interval ?? sub.billingInterval)?.toLowerCase() ?
                      <button type="button" className="mt-auto py-2 text-sm underline" onClick={handlePortal} disabled={busy}>Check billing options in Stripe</button>
                      : <p className="mt-auto text-center text-sm text-green-400">Your current plan</p>
                  )
                ) : review === plan.slug && !isNoPlan && !trialNeedsCard ? (
                  <div className="mt-auto text-sm" role="group" aria-label="Review plan change">
                    <p>Switch to {plan.name} now? This may result in a charge or credit. {charge}.</p>
                    <div className="mt-3 flex flex-wrap gap-3">
                      <button type="button" className={primary} disabled={blocked || !charge} onClick={() => handleCheckout(plan.slug)}>Confirm change</button>
                      <button type="button" className="underline" disabled={busy} onClick={() => setReview(null)}>Go back</button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => trialNeedsCard ? handleActivate(plan.slug) : isNoPlan ? handleCheckout(plan.slug) : setReview(plan.slug)}
                    disabled={blocked || !charge}
                    className={
                      'w-full py-2 rounded-lg text-center text-xs font-medium transition-colors mt-auto inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ' +
                      (isPopular
                        ? 'bg-primary-600 hover:bg-primary-500 text-on-primary'
                        : 'bg-dark-surface3 hover:bg-dark-surface2 text-white border border-dark-border')
                    }
                  >
                    {isLoading ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <>
                        {trialNeedsCard ? 'Subscribe Now' : ended || (isNoPlan && sub.trialAlreadyUsed) ? 'Restart Subscription' : isNoPlan ? 'Start Free Trial' : 'Review change'}
                        <ArrowRight size={12} />
                      </>
                    )}
                  </button>
                )}
              </div>
            )
          }))}
        </div>
      </div>}
    </div>
  )
}

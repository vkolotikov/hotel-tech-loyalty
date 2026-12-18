import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { updateRenewal, type useSubscriptionAccount } from './useSubscriptionAccount'
import { accountDate, accountPrice, subscriptionView, type BillingAccount } from './subscriptionView'
import './subscriptionDetails.css'

export function AccountError({ query }: { query: ReturnType<typeof useSubscriptionAccount> }) {
  const { t } = useTranslation()
  if (!query.isError) return null
  return <p role="status" className="mt-3 text-sm">
    {t(query.denied ? 'account.billing.owner' : 'account.billing.unavailable')}{' '}
    {!query.denied && <button type="button" className="underline" disabled={query.isFetching}
      onClick={() => void query.refetch()}>{t('account.products.check_again')}</button>}
  </p>
}

export function SubscriptionDetails({ account, busy, onBusy, children, currencyNotice, suite = false }: {
  account: BillingAccount
  busy: boolean
  onBusy: (busy: boolean) => void
  children?: ReactNode
  currencyNotice?: ReactNode
  suite?: boolean
}) {
  const { t, i18n } = useTranslation()
  const text = (key: string) => t('account.billing.' + key)
  const price = (value: number | null, currency: string | null) => accountPrice(value, currency, i18n.language)
  const date = (value: string | null) => accountDate(value, i18n.language)
  const client = useQueryClient()
  const [confirm, setConfirm] = useState<'cancel' | 'resume' | null>(null)
  const [feedback, setFeedback] = useState('')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const s = account.subscription
  const view = s && subscriptionView(s, now)
  const approval = view?.confirmationUrl
  const [checking, setChecking] = useState(false)
  const checkPayment = useCallback(async () => {
    setChecking(true)
    try {
      await Promise.all(['subscription-account', 'subscription-status', 'account-products'].map(key =>
        client.invalidateQueries({ queryKey: [key] })))
    } finally {
      setChecking(false)
    }
  }, [client])
  useEffect(() => {
    if (!approval || checking) return
    window.addEventListener('focus', checkPayment)
    return () => window.removeEventListener('focus', checkPayment)
  }, [approval, checking, checkPayment])
  if (!s || !view) return null
  const trialDays = s.trialEnd && view.status === 'trial' ? Math.ceil((Date.parse(s.trialEnd) - now) / 86_400_000) : null
  const rate = price(s.amount, s.currency)
  const when = date(view.at)
  const action = s.ending ? 'resume' : 'cancel'
  const method = s.card ? s.card.brand.toUpperCase() + ' •••• ' + s.card.last4
    : !s.linked ? text('none') : s.hasMethod === false ? text('missing') : text('stripe')
  const grace = account.graceUntil && Date.parse(account.graceUntil) > now ? date(account.graceUntil) : null
  const change = async () => {
    if (busy || confirm !== action) return
    onBusy(true)
    setFeedback('')
    try {
      await updateRenewal(s.id, action)
      setFeedback(action === 'resume' ? 'resumed' : 'cancelled')
    } catch {
      setFeedback('unconfirmed')
    } finally {
      setConfirm(null)
      await Promise.all(['subscription-account', 'subscription-status', 'account-products'].map(key =>
        client.invalidateQueries({ queryKey: [key] })))
      onBusy(false)
    }
  }

  return <div className={'hx-billing' + (suite ? ' hx-billing-suite' : '')} data-billing={view.status}>
    <div className="hx-billing-heading">
      <div>
        <span className="hx-billing-state" data-state={view.status}>{text(view.status)}</span>
        {trialDays != null && trialDays > 0 && <span className="hx-billing-countdown"> · {text('trialEnd')} {new Intl.RelativeTimeFormat(i18n.language).format(trialDays, 'day')}</span>}
        <h2>{s.plan || account.name}</h2>
        {suite && <p>{account.name}</p>}
      </div>
      {rate && <div className="hx-billing-rate">
        <p>{text(s.verifiedPrice ? 'rate' : 'list')}</p>
        <strong>{rate}</strong> {s.interval && <span>{text(s.interval === 'YEARLY' ? 'year' : 'month')}</span>}
        {currencyNotice}
      </div>}
    </div>
    {view.progress !== null && <progress max={1} value={view.progress} aria-label={text('trial')} />}
    <dl>
      {when && <div><dt>{text(view.event)}</dt><dd>{when}</dd></div>}
      {view.showEstimate && <div><dt>{text('estimate')}</dt><dd>{price(s.nextAmount, s.currency)}</dd></div>}
      {view.status !== 'ended' && <div><dt>{text('method')}</dt><dd>{method}</dd></div>}
    </dl>
    {view.status === 'trial' && !s.linked && <p>{text('free')}</p>}
    {view.status === 'ending' && <p>{text('off')}</p>}
    {view.status === 'ended' && <p>{text('restart')}</p>}
    {approval && <div className="hx-billing-confirm hx-bank-approval">
      <strong>{text('approval')}</strong>
      <p role="status">{text('approveHelp')} {grace && t('account.billing.grace', { date: grace })}</p>
      <div className="hx-billing-tools">
        <a className="hx-billing-apply" href={approval} target="_blank" rel="noopener noreferrer">
          {text('approve')} <ExternalLink size={14} aria-hidden="true" />
        </a>
        <button type="button" className="hx-billing-link" disabled={checking || busy} onClick={checkPayment}>
          {checking ? t('account.products.working') : text('checkPayment')}
        </button>
      </div>
    </div>}
    {!approval && view.status === 'due' && <p role="status">{text('failed')} {grace && t('account.billing.grace', { date: grace })}</p>}
    {view.status === 'paused' && <p>{t('account.products.paused')}</p>}
    {!approval && s.linked && view.status !== 'ended' && <p>{text('portal')}</p>}
    <div className="hx-billing-tools">
      {children}
      {view.canRenew && confirm !== action && <button type="button" className="hx-billing-link" disabled={busy}
        onClick={() => { setConfirm(action); setFeedback('') }}>{text(action)}</button>}
      <a className="hx-billing-link" href="mailto:support@hotel-tech.ai">{text('help')}</a>
    </div>
    {confirm === action && view.canRenew && <div className="hx-billing-confirm" role="group" aria-label={text(action)}>
      <p>{t(action === 'cancel' ? 'account.billing.stop' : 'account.billing.restore', { date: when })}</p>
      {action === 'resume' && rate && <strong>{rate} {text(s.interval === 'YEARLY' ? 'year' : 'month')}</strong>}
      <div className="hx-billing-tools">
        <button type="button" disabled={busy} className="hx-billing-apply" onClick={change}>{text(action === 'cancel' ? 'confirmStop' : 'confirmRestore')}</button>
        <button type="button" disabled={busy} className="hx-billing-link" onClick={() => setConfirm(null)}>{t('account.products.cancel')}</button>
      </div>
    </div>}
    {feedback && <p role="status">{text(feedback)}</p>}
    <details>
      <summary>{text('invoices')} ({account.invoices.length})</summary>
      {!account.invoices.length && <p>{text('empty')}</p>}
      {account.invoices.map((row, i) => <div key={i} className="hx-billing-invoice">
        <span>{accountDate(row.date, i18n.language, true)}</span>
        <span>{['paid', 'failed', 'action_required', 'void', 'uncollectible'].includes(row.status) ? text('invoice_' + row.status) : row.status}</span>
        <strong>{price(row.amount, row.currency)}</strong>
        {row.url && <a className="hx-billing-link" href={row.url} target="_blank" rel="noopener noreferrer">
          {t('account.products.open')} <ExternalLink size={13} aria-hidden="true" />
        </a>}
      </div>)}
    </details>
  </div>
}

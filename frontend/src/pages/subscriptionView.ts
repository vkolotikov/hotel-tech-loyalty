export interface BillingAccount {
  name: string
  subscription: Contract | null
  graceUntil: string | null
  invoices: { date: string; status: string; amount: number; currency: string; url: string | null }[]
}

export interface Contract {
  id: string
  status: string
  plan: string | null
  slug: string | null
  linked: boolean
  ending: boolean
  amount: number | null
  currency: string | null
  interval: 'MONTHLY' | 'YEARLY' | null
  trialStart: string | null
  trialEnd: string | null
  periodEnd: string | null
  retryAt: string | null
  confirmationUrl?: string | null
  verifiedPrice: boolean
  hasMethod: boolean | null
  card: { brand: string; last4: string } | null
  nextAmount: number | null
}

export function subscriptionView(s: Contract, now: number) {
  const trial = s.status === 'TRIALING'
  const expired = trial && !s.linked && !!s.trialEnd && Date.parse(s.trialEnd) <= now
  const ended = expired || s.status === 'CANCELED' || s.status === 'EXPIRED'
  const overdue = ['PAST_DUE', 'PAST_DUE_GRACE', 'UNPAID'].includes(s.status)
  const paused = s.status === 'PAUSED'
  const live = (trial || s.status === 'ACTIVE') && !ended
  const ending = live && s.ending
  const status = ended ? 'ended' : paused ? 'paused' : overdue ? 'due' : ending ? 'ending'
    : trial ? 'trial' : live ? 'active' : 'unknown'
  const confirmationUrl = s.linked && (live || s.status === 'PAST_DUE') && s.confirmationUrl &&
    /^https:\/\/(?:invoice|pay)\.stripe\.com\/\S+$/.test(s.confirmationUrl) ? s.confirmationUrl : null
  const event = ended ? 'endedOn' : paused || overdue ? 'retryAt' : ending ? 'accessUntil'
    : trial ? (s.linked ? 'first' : 'trialEnd') : s.linked && live ? 'renewal' : 'periodEnd'
  const date = paused || overdue ? s.retryAt : ending ? s.periodEnd ?? s.trialEnd
    : trial || (ended && !s.linked) ? s.trialEnd ?? s.periodEnd : s.periodEnd
  // A cancelled subscription can still carry its original future period boundary.
  const at = ended && date && Date.parse(date) > now ? null : date
  const canRenew = live && s.linked && !!at && Date.parse(at) > now
  const start = Date.parse(s.trialStart ?? '')
  const end = Date.parse(s.trialEnd ?? '')
  const progress = live && trial && !ending && start < end ? Math.min(1, Math.max(0, (now - start) / (end - start))) : null
  return { status, event, at, progress, canRenew, confirmationUrl, showEstimate: !confirmationUrl && live && !ending && s.linked && s.nextAmount != null }
}

export function accountPrice(amount: number | null, currency: string | null, locale: string) {
  if (amount == null || !Number.isSafeInteger(amount) || !currency || !/^[a-z]{3}$/i.test(currency)) return null
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount / 100)
}

export function accountDate(value: string | null, locale: string, short = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return null
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: short ? undefined : 'short' }).format(new Date(value))
}

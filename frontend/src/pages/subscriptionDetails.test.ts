import { describe, expect, it, vi } from 'vitest'
import { accountDate, accountPrice, subscriptionView, type Contract } from './subscriptionView'

import { updateRenewal } from './useSubscriptionAccount'
import { api } from '../lib/api'

vi.mock('../lib/api', () => ({ api: { post: vi.fn() } }))
vi.mock('../stores/authStore', () => ({ useAuthStore: vi.fn() }))

const now = Date.parse('2026-10-04T00:00:00Z')
const plan: Contract = {
  status: 'TRIALING', linked: false, id: 'trial', plan: 'Growth', slug: 'growth', amount: 12505,
  trialStart: '2026-10-01T00:00:00Z', trialEnd: '2026-10-13T00:00:00Z', periodEnd: '2026-11-01T00:00:00Z',
  ending: false, currency: 'eur', verifiedPrice: false, card: null, hasMethod: null,
  retryAt: null, interval: 'MONTHLY', nextAmount: null,
}
const view = (fields: Partial<Contract>) => subscriptionView({ ...plan, ...fields }, now)

describe('subscription details', () => {
  it('only offers approval on an open linked contract with a Stripe invoice link', () => {
    const url = 'https://invoice.stripe.com/i/confirm'
    const due = { status: 'PAST_DUE', linked: true, confirmationUrl: url }
    expect(view(due).confirmationUrl).toBe(url)
    expect(view({ ...due, linked: false }).confirmationUrl).toBeNull()
    expect(view({ ...due, confirmationUrl: undefined }).confirmationUrl).toBeNull()
    for (const status of ['CANCELED', 'EXPIRED', 'UNPAID', 'PAUSED']) {
      expect(view({ ...due, status }).confirmationUrl).toBeNull()
    }
    for (const confirmationUrl of ['https://invoice.stripe.com.example.org/i', 'https://invoice.stripe.com@example.org/i', 'javascript:void(0)', 'http://pay.stripe.com/i']) {
      expect(view({ ...due, confirmationUrl }).confirmationUrl).toBeNull()
    }
    expect(view({ ...due, status: 'ACTIVE', nextAmount: 12505 }).showEstimate).toBe(false)
  })

  it('uses the real trial window and distinguishes a free trial from a scheduled payment', () => {
    expect(view({})).toMatchObject({ event: 'trialEnd', at: plan.trialEnd, progress: 0.25, canRenew: false })
    expect(view({ linked: true, nextAmount: 0 })).toMatchObject({ event: 'first', at: plan.trialEnd, canRenew: true, showEstimate: true })
    expect(view({ trialStart: null }).progress).toBeNull()
    expect(view({ trialEnd: '2026-10-03' }).status).toBe('ended')
  })
  it('only shows a renewal and estimate for a live automatic subscription', () => {
    const active = { status: 'ACTIVE', linked: true, nextAmount: 9905 }
    expect(view(active)).toMatchObject({ event: 'renewal', showEstimate: true, at: plan.periodEnd })
    expect(view({ ...active, linked: false })).toMatchObject({ event: 'periodEnd', canRenew: false, showEstimate: false })
    expect(view({ ...active, ending: true })).toMatchObject({ status: 'ending', event: 'accessUntil', showEstimate: false, canRenew: true })
    expect(view({ ...active, status: 'CANCELED', ending: true })).toMatchObject({ status: 'ended', at: null, canRenew: false, showEstimate: false })
    expect(view({ ...active, status: 'CANCELED', periodEnd: '2026-09-01' }).at).toBe('2026-09-01')
    expect(view({ ...active, periodEnd: null }).canRenew).toBe(false)
  })
  it.each(['PAUSED', 'UNPAID', 'PAST_DUE'])('does not imply a renewal on %s', status => {
    expect(view({ status, linked: true, nextAmount: 100 })).toMatchObject({ at: null, showEstimate: false, canRenew: false })
    expect(view({ status, retryAt: '2026-10-08' }).at).toBe('2026-10-08')
  })
  it('preserves cents, zero and missing prices and handles invalid dates', () => {
    expect(accountPrice(12505, 'eur', 'en-US')).toBe('€125.05')
    expect(accountPrice(0, 'USD', 'en-US')).toBe('$0.00')
    expect(accountPrice(null, 'eur', 'en-US')).toBeNull()
    expect(accountDate('invalid', 'en-US')).toBeNull()
  })
})

describe('account renewal requests', () => {
  it.each(['cancel', 'resume'] as const)('posts %s to the account route and checks the confirmed state', async action => {
    const post = vi.mocked(api.post)
    post.mockResolvedValueOnce({ data: { id: 'my-plan', ending: action === 'cancel' } })
    await updateRenewal('my-plan', action)
    expect(post).toHaveBeenLastCalledWith('/v1/auth/subscription/account/renewal', { id: 'my-plan', action }, expect.anything())
    post.mockResolvedValueOnce({ data: { id: 'another-plan', ending: action === 'cancel' } })
    await expect(updateRenewal('my-plan', action)).rejects.toThrow()
    post.mockResolvedValueOnce({ data: { id: 'my-plan', ending: action !== 'cancel' } })
    await expect(updateRenewal('my-plan', action)).rejects.toThrow()
  })
})

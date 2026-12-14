import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../i18n'
import { AccountProducts } from './AccountProducts.tsx'
import {
  awaitsPayment, canPayFor, choiceAmount, choiceFor, optionCards, PAYMENT_READINGS, planAction, subscribeStartsOpen, trialNoticeIsStale, wantsSubscribe, yearlyChoices,
  type ModulesState, type PlanChoice,
} from './accountProducts'
import type { TierRow } from './productPackages'

const auth = vi.hoisted(() => ({
  token: 'test-session' as string | null,
  user: { id: 7, email: 'owner@example.test', user_type: 'staff', workspaces: { loyalty: { landing: true, only: true } } },
}))
vi.mock('../stores/authStore', () => {
  const useAuthStore = (selector?: (state: typeof auth) => unknown) => selector ? selector(auth) : auth
  useAuthStore.setState = vi.fn()
  return { useAuthStore }
})
vi.mock('../lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => {})), post: vi.fn() } }))

afterEach(() => { auth.token = 'test-session' })

const opt = (pkg: 'lite' | 'standard' | 'pro', amount: number, extra: number, available = true) =>
  ({ package: pkg, plan_slug: `p_${pkg}`, available, monthly_amount: amount, yearly_amount: Math.round(amount * 12 * 0.85), extra_monthly_amount: extra, currency: 'eur', features: {} })

const tier = (pkg: 'lite' | 'standard' | 'pro', amount: number, features: Record<string, string> = {}): TierRow =>
  ({ package: pkg, monthly_amount: amount, yearly_amount: Math.round(amount * 12 * 0.85), currency: 'eur', features })
const loyaltyTiers = [
  tier('lite', 4900, { max_loyalty_members: '500', max_team_members: '2', campaigns: 'false' }),
  tier('standard', 8500, { max_loyalty_members: '2500', max_team_members: '5', campaigns: 'true' }),
  tier('pro', 14900, { max_loyalty_members: 'unlimited', max_team_members: '25', campaigns: 'true', priority_support: 'priority' }),
]
const choice = (pkg: 'lite' | 'standard' | 'pro', amount: number, more: Partial<PlanChoice> = {}): PlanChoice =>
  ({ packages: { loyalty: pkg }, plan_slug: pkg === 'standard' ? 'loyalty' : `loyalty_${pkg}`, available: true, monthly_amount: amount, yearly_amount: Math.round(amount * 12 * 0.85), currency: 'eur', ...more })

const loyaltyOnly: ModulesState = {
  organization: { name: 'Loyal Cafe' }, on_modules: true, modules: ['loyalty'], packages: { loyalty: 'standard' }, landing: 'loyalty',
  plan: { slug: 'loyalty', monthly_amount: 8500, yearly_amount: 86700, currency: 'eur' },
  subscription: { status: 'TRIALING', active: true, plan_slug: 'loyalty', trial_end: '2026-11-09T12:00:00Z', period_end: null },
  products: [
    { key: 'appointments', held: false, package: null, can_remove: false, options: [opt('standard', 0, 0, false)] },
    { key: 'loyalty', held: true, package: 'standard', can_remove: false, options: [opt('lite', 4900, -3600), opt('pro', 14900, 6400)], tiers: loyaltyTiers },
    { key: 'content', held: false, package: null, can_remove: false, options: [opt('lite', 12400, 3900), opt('standard', 17000, 8500), opt('pro', 23400, 14900)] },
  ],
  choices: [choice('lite', 4900), choice('standard', 8500), choice('pro', 14900)],
  can_manage: true, billing_available: true, yearly_discount_percent: 15,
}
const ended: ModulesState = { ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, status: 'EXPIRED', active: false } }
const cardSaved: ModulesState = { ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, card_on_file: true } }

function render(data: ModulesState | undefined, path = '/account/products') {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  if (data) client.setQueryData(['account-products'], data)
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={client}><AccountProducts /></QueryClientProvider>
    </MemoryRouter>,
  )
  client.clear()
  return html
}

describe('Plan & products', () => {
  it('displays the estimate for the actual choice, then its unchanged bill next to payment', () => {
    const estimates = { GBP: { monthly_amount: 6800, yearly_amount: 69360 } }
    const html = render({ ...loyaltyOnly, plan: { ...loyaltyOnly.plan!, estimates },
      choices: [choice('standard', 8500, { estimates })] }, '/account/products?subscribe=1')
    expect(html).toContain('Estimates in GBP. Billed in EUR.')
    expect(html).toMatch(/data-subscribe-total=""[^>]*>HexaTech Loyalty: £68 a month/)
    expect(html).toMatch(/data-subscribe-charge=""[^>]*>Billed at €85 per month[\s\S]*data-pay="MONTHLY"/)
  })

  it('shows a Loyalty-only plan, its price and trial, and offers Content for the server\'s difference', () => {
    const html = render(loyaltyOnly)
    expect(html).toContain('Plan &amp; products')
    expect(html).toContain('Loyal Cafe')
    expect(html).toContain('HexaTech Loyalty')
    expect(html).toContain('€85')
    expect(html).toContain('Free trial until')
    // One way to pay: the packages first (2026-12-04; before, two buttons paid for Standard, unseen).
    expect(html).toMatch(/data-subscribe-open=""[^>]*>[\s\S]*?Choose package and subscribe/)
    expect(html).not.toContain('data-subscribe="pay"')
    expect(html).not.toContain('Pay monthly')
    expect(html).toContain('or €867 a year (Save 15%)')
    expect(html).toContain('Package: Standard')
    expect(html).toContain('Change package')
    expect(html).toContain('Add from €39 a month')
    expect(html).toContain('Not available online yet')
    expect(html).toContain('href="/loyalty"')
  })

  it('tells staff who may not change the plan to ask, with no buttons that would be refused', () => {
    const html = render({ ...loyaltyOnly, can_manage: false })
    expect(html).toContain('Ask an owner or a manager to add it')
    expect(html).toContain('Only an owner or a manager can change the plan.')
    expect(html).not.toContain('Choose package and subscribe')
    expect(html).not.toContain('Change package')
    expect(html).not.toContain('Add from €39 a month')
    // They can still look at the packages; opened, nothing there pays.
    expect(html).toMatch(/data-subscribe-open=""[^>]*>[\s\S]*?See packages/)
    const open = render({ ...loyaltyOnly, can_manage: false }, '/account/products?subscribe=1')
    expect(open).toContain('data-subscribe="view"')
    expect(open).toContain('Packages and prices')
    expect(open.match(/data-package="/g)).toHaveLength(3)
    expect(open).not.toContain('type="radio"')
    expect(open).not.toContain('Continue to payment')
  })

  it('opens the packages from ?subscribe=1 with what each includes, the trial marked and the server\'s total', () => {
    const html = render(loyaltyOnly, '/account/products?subscribe=1')
    expect(html).toContain('data-subscribe="pay"')
    expect(html).toContain('Choose your package')
    expect(html.match(/type="radio"/g)).toHaveLength(3)
    const input = (pkg: string) => html.match(new RegExp(`<input[^>]*value="${pkg}"[^>]*>`))?.[0] ?? ''
    expect(input('standard')).toContain('checked=""')
    expect(input('lite')).not.toContain('checked=""')
    expect(html).toMatch(/data-package="standard"[\s\S]*?Your trial/)
    expect(html).toContain('Up to 500 members')
    expect(html).toContain('<span class="sr-only">Not included: </span>Email and SMS campaigns')
    expect(html).toContain('Unlimited members')
    expect(html).toContain('€49')
    expect(html).toContain('€149')
    expect(html).toContain('Yearly · Save 15%')
    expect(html).toMatch(/data-subscribe-total=""[^>]*>HexaTech Loyalty: €85 a month/)
    expect(html).toMatch(/Your card is charged when your free trial ends on [^<]+, not before\./)
    expect(html).toMatch(/data-pay="MONTHLY"[^>]*>[\s\S]*?Continue to payment/)
    // The opening button is gone while the packages are open.
    expect(html).not.toContain('data-subscribe-open')
  })

  it('opens the packages by itself for a plan that ended: choosing one and paying is all there is to do', () => {
    const html = render(ended)
    expect(html).toContain('Ended: start your plan again')
    expect(html).toContain('data-subscribe="pay"')
    expect(html.match(/type="radio"/g)).toHaveLength(3)
    expect(html).toMatch(/data-package="standard"[\s\S]*?Current/)
    expect(html).toContain('You pay on Stripe’s secure page.')
    expect(html).toContain('Continue to payment')
    // Nothing closes it, and the trial's sentence is not said of a plan that ended.
    expect(html).not.toContain('Not now')
    expect(html).not.toContain('not before')
  })

  it('offers the card and the invoices, not a second payment, once a card is saved during the trial', () => {
    const html = render(cardSaved, '/account/products?subscribe=1')
    expect(html).toMatch(/Free trial until [^<]+\. Your card is saved: the first payment is taken then\./)
    expect(html).toContain('Card and invoices')
    expect(html).not.toContain('Continue to payment')
    expect(html).not.toContain('Choose package and subscribe')
    // The packages can still be read, with nothing to choose.
    expect(html).toContain('data-subscribe="view"')
    expect(html).not.toContain('type="radio"')
  })

  it('names each product\'s packages apart when the plan holds two', () => {
    const pair: ModulesState = {
      ...loyaltyOnly, modules: ['loyalty', 'content'], packages: { loyalty: 'standard', content: 'lite' },
      plan: { slug: 'loyalty-content_lite', monthly_amount: 12400, yearly_amount: 126480, currency: 'eur' },
      products: [
        loyaltyOnly.products[1],
        { key: 'content', held: true, package: 'lite', can_remove: true, options: [], tiers: [tier('lite', 3900), tier('standard', 8500), tier('pro', 14900)] },
      ],
      choices: [{ packages: { loyalty: 'standard', content: 'lite' }, plan_slug: 'loyalty-content_lite', available: true, monthly_amount: 12400, yearly_amount: 126480, currency: 'eur' }],
    }
    const html = render(pair, '/account/products?subscribe=1')
    expect(html).toContain('data-subscribe-product="loyalty"')
    expect(html).toContain('data-subscribe-product="content"')
    expect(html.match(/type="radio"/g)).toHaveLength(6)
    expect(html).toMatch(/data-subscribe-total=""[^>]*>HexaTech Loyalty \+ HexaTech Content Lite: €124 a month/)
  })

  it('sends a full customer to Billing in the full admin', () => {
    const html = render({ ...loyaltyOnly, on_modules: false, modules: ['appointments', 'loyalty', 'content'], plan: null,
      packages: {}, products: loyaltyOnly.products.map(p => ({ key: p.key, held: true })) })
    expect(html).toContain('Your plan includes every product')
    expect(html).toContain('href="/billing"')
  })

  it('needs a sign-in', () => {
    auth.token = null
    expect(render(undefined)).toBe('')
  })
})

describe('Plan & products: the rules of paying (2026-12-04)', () => {
  it('pays for a trial, starts an ended plan again, and manages the card of a paid plan or of a trial whose card is saved', () => {
    expect(planAction(loyaltyOnly)).toBe('activate')
    expect(planAction(ended)).toBe('restart')
    expect(planAction(cardSaved)).toBe('portal')
    expect(planAction({ ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, card_on_file: false } })).toBe('activate')
    expect(planAction({ ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, card_on_file: null } })).toBe('activate')
    expect(planAction({ ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, status: 'ACTIVE' } })).toBe('portal')
    expect(planAction({ ...loyaltyOnly, can_manage: false })).toBeNull()
    expect(planAction({ ...loyaltyOnly, billing_available: false })).toBeNull()
  })

  it('opens the packages for ?subscribe=1 and for a plan that ended, never for a full customer', () => {
    expect(wantsSubscribe('?subscribe=1')).toBe(true)
    expect(wantsSubscribe('subscribe=1&success=1')).toBe(true)
    expect(wantsSubscribe('?subscribe=0')).toBe(false)
    expect(wantsSubscribe('')).toBe(false)
    expect(subscribeStartsOpen(loyaltyOnly, false)).toBe(false)
    expect(subscribeStartsOpen(loyaltyOnly, true)).toBe(true)
    expect(subscribeStartsOpen(ended, false)).toBe(true)
    expect(subscribeStartsOpen({ ...ended, can_manage: false }, false)).toBe(false)
    expect(subscribeStartsOpen({ ...loyaltyOnly, on_modules: false }, true)).toBe(false)
  })

  it('finds the server\'s choice for the packages picked, and none for a pick it did not name', () => {
    expect(choiceFor(loyaltyOnly, { loyalty: 'pro' })?.plan_slug).toBe('loyalty_pro')
    expect(choiceFor(loyaltyOnly, { loyalty: 'standard' })?.monthly_amount).toBe(8500)
    expect(choiceFor(loyaltyOnly, {})).toBeNull()
    expect(choiceFor({ ...loyaltyOnly, choices: undefined }, { loyalty: 'pro' })).toBeNull()
  })

  it('pays only for a choice billing sells with a price for the period', () => {
    const pro = choiceFor(loyaltyOnly, { loyalty: 'pro' })
    expect(choiceAmount(pro, 'MONTHLY')).toBe(14900)
    expect(choiceAmount(pro, 'YEARLY')).toBe(151980)
    expect(canPayFor(pro, 'MONTHLY')).toBe(true)
    expect(canPayFor(choice('pro', 14900, { available: false }), 'MONTHLY')).toBe(false)
    expect(canPayFor(choice('pro', 14900, { yearly_amount: null }), 'YEARLY')).toBe(false)
    expect(canPayFor(null, 'MONTHLY')).toBe(false)
    expect(yearlyChoices(loyaltyOnly)).toBe(true)
    expect(yearlyChoices({ choices: [choice('lite', 4900, { yearly_amount: null })] })).toBe(false)
    expect(yearlyChoices({})).toBe(false)
  })

  it('reads billing again after a payment while the plan still asks to be paid for, a few times and no more', () => {
    expect(awaitsPayment(loyaltyOnly)).toBe(true)
    expect(awaitsPayment(ended)).toBe(true)
    expect(awaitsPayment(cardSaved)).toBe(false)
    expect(awaitsPayment({ ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, status: 'ACTIVE' } })).toBe(false)
    expect(PAYMENT_READINGS[0]).toBe(0)
    expect(PAYMENT_READINGS.length).toBeLessThanOrEqual(6)
    expect(PAYMENT_READINGS.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(40000)
  })

  it('reads the sign-in answer again when a workspace would still say "free trial" about a plan that is paid for', () => {
    const end = '2026-12-11T10:00:00+00:00'
    // A trial nobody has paid for: the notice is right, nothing to read.
    expect(trialNoticeIsStale(loyaltyOnly, end)).toBe(false)
    // Its card is saved, it is paid, or it is over: the notice this device keeps is out of date.
    expect(trialNoticeIsStale(cardSaved, end)).toBe(true)
    expect(trialNoticeIsStale({ ...loyaltyOnly, subscription: { ...loyaltyOnly.subscription, status: 'ACTIVE' } }, end)).toBe(true)
    expect(trialNoticeIsStale(ended, end)).toBe(true)
    // No notice on this device, the plan not read yet, or a full customer: nothing to do.
    expect(trialNoticeIsStale(cardSaved, null)).toBe(false)
    expect(trialNoticeIsStale(undefined, end)).toBe(false)
    expect(trialNoticeIsStale({ ...cardSaved, on_modules: false }, end)).toBe(false)
  })

  it('shows a package change by what the plan\'s price changes by, the server\'s difference, with the package\'s own lines', () => {
    const lines = [{ key: 'lite' as const, price: '€49', note: null, lines: [{ text: 'Up to 500 members', included: true }] }, { key: 'pro' as const, price: '€149', note: null, lines: [{ text: 'Unlimited members', included: true }] }]
    const cards = optionCards([opt('lite', 4900, -3600), opt('pro', 14900, 6400)], lines, 'en')
    expect(cards.map(card => [card.key, card.price])).toEqual([['lite', '−€36'], ['pro', '+€64']])
    expect(cards[1].lines[0].text).toBe('Unlimited members')
    expect(optionCards([{ ...opt('pro', 14900, 0), extra_monthly_amount: null }], lines, 'en')[0].price).toBeNull()
    expect(optionCards([opt('standard', 8500, 8500)], [], 'en')[0]).toEqual({ key: 'standard', price: '+€85', note: null, lines: [] })
  })
})

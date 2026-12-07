import { describe, expect, it } from 'vitest'
import i18n from '../i18n'
import type { ModulePlan } from './productSignup'
import { fromAmount, fromPrice, packageCards, shownPeriod, suiteCards, suiteFromPrice, suitePlansOnly, suiteYearlySaving, tiersOf, wantsPackages, yearlyOffered, type SuitePlan, type TierRow } from './productPackages'

const t = i18n.getFixedT('en')
const plan = (slug: string, monthly: number | null, features: Record<string, string> = {}, more: Partial<ModulePlan> = {}): ModulePlan => ({
  slug, modules: [slug.split('_')[0]], monthly_amount: monthly, yearly_amount: monthly == null ? null : Math.round(monthly * 12 * 0.85),
  currency: 'eur', trial_days: 7, features, available: true, ...more,
})
const catalogue: ModulePlan[] = [
  plan('loyalty_pro', 14900, { max_loyalty_members: 'unlimited', max_team_members: '25', campaigns: 'true', push_notifications: 'true', wallet: 'true', priority_support: 'priority' }),
  plan('loyalty', 8500, { max_loyalty_members: '2500', max_team_members: '5', campaigns: 'true', push_notifications: 'true', wallet: 'true' }),
  plan('loyalty_lite', 4900, { max_loyalty_members: '500', max_team_members: '2', campaigns: 'false', push_notifications: 'false', wallet: 'false' }),
  plan('content_lite', 3900), plan('content', 8500), plan('content_pro', 14900),
  // A pair is never one product's package.
  { ...plan('loyalty-content', 17000), modules: ['loyalty', 'content'] },
]

describe('a product\'s packages from the catalogue (owner 2026-12-04)', () => {
  it('lists Lite, Standard and Pro cheapest first, whatever the catalogue\'s order, and never a pair', () => {
    expect(tiersOf(catalogue, 'loyalty').map(tier => [tier.package, tier.monthly_amount])).toEqual([['lite', 4900], ['standard', 8500], ['pro', 14900]])
    expect(tiersOf(catalogue, 'content').map(tier => tier.monthly_amount)).toEqual([3900, 8500, 14900])
  })

  it('leaves out a package the catalogue lacks or does not sell, and has none before the catalogue is read', () => {
    const some = [plan('crm', 8500), plan('crm_pro', 14900, {}, { available: false })]
    expect(tiersOf(some, 'crm').map(tier => tier.package)).toEqual(['standard'])
    expect(tiersOf(null, 'crm')).toEqual([])
    expect(tiersOf([], 'time')).toEqual([])
  })

  it('names the smallest monthly price as "from", in the visitor\'s language', () => {
    expect(fromAmount(tiersOf(catalogue, 'content'))).toEqual({ amount: 3900, currency: 'eur' })
    expect(fromPrice(tiersOf(catalogue, 'loyalty'), 'en')).toBe('€49')
    expect(fromPrice(tiersOf(catalogue, 'loyalty'), 'de')).toMatch(/49\s?€/)
    expect(fromPrice([], 'en')).toBeNull()
    expect(fromPrice([{ package: 'standard', monthly_amount: null, currency: 'eur' }], 'en')).toBeNull()
  })

  it('offers yearly only where every package shown has a year\'s price', () => {
    const tiers = tiersOf(catalogue, 'loyalty')
    expect(yearlyOffered(tiers)).toBe(true)
    expect(shownPeriod(tiers, 'YEARLY')).toBe('YEARLY')
    const oneWithout: TierRow[] = [...tiers.slice(0, 2), { ...tiers[2], yearly_amount: null }]
    expect(yearlyOffered(oneWithout)).toBe(false)
    expect(shownPeriod(oneWithout, 'YEARLY')).toBe('MONTHLY')
    expect(yearlyOffered([])).toBe(false)
  })

  it('draws a month\'s price, and for yearly the month it works out at with the year under it', () => {
    const billed = (price: string) => `${price} billed yearly`
    const monthly = packageCards('loyalty', tiersOf(catalogue, 'loyalty'), 'MONTHLY', t, 'en', billed)
    expect(monthly.map(card => [card.key, card.price, card.note])).toEqual([['lite', '€49', null], ['standard', '€85', null], ['pro', '€149', null]])
    const yearly = packageCards('loyalty', tiersOf(catalogue, 'loyalty'), 'YEARLY', t, 'en', billed)
    expect(yearly[1].price).toBe('€72.25')
    expect(yearly[1].note).toBe('€867 billed yearly')
  })

  it('says what each package includes from what the server grants it', () => {
    const cards = packageCards('loyalty', tiersOf(catalogue, 'loyalty'), 'MONTHLY', t, 'en', price => price)
    const lite = cards[0].lines
    expect(lite.find(line => line.text === 'Up to 500 members')?.included).toBe(true)
    expect(lite.find(line => line.text === 'Email and SMS campaigns')?.included).toBe(false)
    expect(cards[1].lines.find(line => line.text === 'Email and SMS campaigns')?.included).toBe(true)
    expect(cards[2].lines.find(line => line.text === 'Unlimited members')?.included).toBe(true)
    expect(cards[2].lines.find(line => line.text === 'Priority support')?.included).toBe(true)
    expect(cards[1].lines.find(line => line.text === 'Priority support')?.included).toBe(false)
  })

  it('opens the packages at once only for ?packages=1', () => {
    expect(wantsPackages('?packages=1')).toBe(true)
    expect(wantsPackages('?redirect=%2F&packages=1')).toBe(true)
    expect(wantsPackages('?packages=0')).toBe(false)
    expect(wantsPackages('')).toBe(false)
  })
})

describe("the full suite's plans on its sign-up page (owner 2026-12-07)", () => {
  const suite = (slug: string, name: string, monthly: number, yearly: number | null = monthly * 10): SuitePlan =>
    ({ slug, name, monthlyAmount: monthly, yearlyAmount: yearly, currency: 'usd', trialDays: 7 })
  // What GET /v1/plans answers: the Appointments plan the admin's Billing still sells comes with the three.
  const answer = [suite('enterprise', 'Enterprise', 35900), suite('appointments', 'HexaTech Appointments', 8500),
    suite('starter', 'Starter', 14900), suite('growth', 'Growth', 26900)]

  it('keeps Starter, Growth and Enterprise alone, in that order', () => {
    expect(suitePlansOnly(answer).map(p => p.slug)).toEqual(['starter', 'growth', 'enterprise'])
    expect(suitePlansOnly([suite('appointments', 'HexaTech Appointments', 8500)])).toEqual([])
  })

  it('prices each plan by the month, and yearly as the month it works out at', () => {
    const plans = suitePlansOnly(answer)
    expect(suiteFromPrice(plans, 'en')).toBe('$149')
    const monthly = suiteCards(plans, 'MONTHLY', t, 'en', price => `${price} billed yearly`)
    expect(monthly.map(c => [c.key, c.name, c.price, c.note])).toEqual([
      ['starter', 'Starter', '$149', null], ['growth', 'Growth', '$269', null], ['enterprise', 'Enterprise', '$359', null],
    ])
    const yearly = suiteCards(plans, 'YEARLY', t, 'en', price => `${price} billed yearly`)
    expect(yearly[1].price).toBe('$224.17')
    expect(yearly[1].note).toBe('$2,690 billed yearly')
  })

  it('lists what a plan includes and what it does not', () => {
    const [starter, , enterprise] = suiteCards(suitePlansOnly(answer), 'MONTHLY', t, 'en', price => price)
    expect(starter.lines.find(l => l.text.startsWith('Booking engine'))?.included).toBe(false)
    expect(enterprise.lines.every(l => l.included)).toBe(true)
  })

  it("offers yearly with its saving only where every plan has a year's price", () => {
    expect(suiteYearlySaving(suitePlansOnly(answer))).toBe(17)
    expect(suiteYearlySaving([suite('starter', 'Starter', 14900, null), suite('growth', 'Growth', 26900)])).toBeNull()
    expect(suiteYearlySaving([])).toBeNull()
  })
})

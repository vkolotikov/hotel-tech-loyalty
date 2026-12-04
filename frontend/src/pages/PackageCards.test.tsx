import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import '../i18n'
import { PackageCards, PeriodSwitch, ProductPackages } from './PackageCards'
import type { ModulePlan } from './productSignup'
import type { PackageCardModel } from './productPackages'

const cards: PackageCardModel[] = [
  { key: 'lite', price: '€49', note: null, lines: [{ text: 'Up to 500 members', included: true }, { text: 'Email and SMS campaigns', included: false }] },
  { key: 'standard', price: '€85', note: '€867 billed yearly', lines: [{ text: 'Up to 2,500 members', included: true }] },
  { key: 'pro', price: null, note: null, lines: [] },
]
const plan = (slug: string, monthly: number): ModulePlan => ({
  slug, modules: ['content'], monthly_amount: monthly, yearly_amount: Math.round(monthly * 12 * 0.85), currency: 'eur', trial_days: 7, features: {}, available: true,
})
const content = [plan('content_lite', 3900), plan('content', 8500), plan('content_pro', 14900)]

describe('the package cards (owner 2026-12-04)', () => {
  it('shows each package\'s name, price, mark and lines, and says "not included" to whoever cannot see the dash', () => {
    const html = renderToStaticMarkup(<PackageCards cards={cards} tone="dark" marks={{ standard: 'Your trial' }} perMonth="per month" notIncluded="Not included" />)
    expect(html.match(/data-package="/g)).toHaveLength(3)
    expect(html).toMatch(/data-package="lite"[\s\S]*Lite[\s\S]*€49[\s\S]*per month/)
    expect(html).toContain('Your trial')
    expect(html).toContain('€867 billed yearly')
    expect(html).toContain('<span class="sr-only">Not included: </span>Email and SMS campaigns')
    expect(html).not.toContain('<span class="sr-only">Not included: </span>Up to 500 members')
    // Read only: nothing to choose.
    expect(html).not.toContain('type="radio"')
    // A package without a price draws no "per month" of its own.
    expect(html.match(/per month/g)).toHaveLength(2)
  })

  it('is one radio group when a package is to be chosen, with what cannot be chosen switched off and said why', () => {
    const html = renderToStaticMarkup(<PackageCards cards={cards} tone="light" perMonth="per month" notIncluded="Not included"
      choose={{ name: 'package-loyalty', legend: 'Move to which package?', value: 'standard', onChange: () => {}, unavailable: { pro: 'not online yet' } }} />)
    expect(html).toContain('<legend class="sr-only">Move to which package?</legend>')
    expect(html.match(/type="radio"/g)).toHaveLength(3)
    expect(html.match(/name="package-loyalty"/g)).toHaveLength(3)
    const input = (pkg: string) => html.match(new RegExp(`<input[^>]*value="${pkg}"[^>]*>`))?.[0] ?? ''
    expect(input('standard')).toContain('checked=""')
    expect(input('lite')).not.toContain('checked=""')
    expect(input('pro')).toContain('disabled=""')
    expect(input('standard')).not.toContain('disabled=""')
    expect(html).toContain('not online yet')
  })

  it('switches between monthly and yearly with the pressed one said', () => {
    const html = renderToStaticMarkup(<PeriodSwitch value="YEARLY" onChange={() => {}} tone="dark" label="Billing period" monthly="Monthly" yearly="Yearly" save="Save 15%" />)
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Billing period"')
    expect(html).toMatch(/aria-pressed="false"[^>]*>Monthly/)
    expect(html).toMatch(/aria-pressed="true"[^>]*>Yearly · Save 15%/)
  })
})

describe('a product\'s sign-up page: the price after the trial, and its packages one press away', () => {
  it('says what it costs from and keeps the packages closed until asked for', () => {
    const html = renderToStaticMarkup(<ProductPackages product="content" brand="HexaTech Content" plans={content} trialDays={7} />)
    expect(html).toContain('Then from €39 a month.')
    expect(html).toMatch(/aria-expanded="false"[^>]*>See packages/)
    expect(html).not.toContain('data-packages')
    expect(html).not.toContain('data-package=')
    expect(html).not.toContain('Yearly')
  })

  it('opens with all three packages, the trial marked on Standard and when the package is chosen', () => {
    const html = renderToStaticMarkup(<ProductPackages product="content" brand="HexaTech Content" plans={content} trialDays={7} startOpen />)
    expect(html).toMatch(/aria-expanded="true"[^>]*>Hide packages/)
    expect(html).toContain('data-packages="content"')
    expect(html).toContain('aria-label="HexaTech Content: packages and prices"')
    expect(html.match(/data-package="/g)).toHaveLength(3)
    expect(html).toMatch(/data-package="standard"[\s\S]*Your trial[\s\S]*€85/)
    expect(html).toContain('€39')
    expect(html).toContain('€149')
    expect(html).toContain('Yearly · Save 15%')
    expect(html).toContain('Your 7-day trial runs on Standard. You choose Lite, Standard or Pro when you subscribe; nothing is charged before.')
  })

  it('shows no price while the catalogue is being read, and a placeholder where the packages will be', () => {
    const closed = renderToStaticMarkup(<ProductPackages product="content" brand="HexaTech Content" plans={null} trialDays={7} />)
    expect(closed).not.toContain('data-from-price')
    expect(closed).toContain('See packages')
    const open = renderToStaticMarkup(<ProductPackages product="content" brand="HexaTech Content" plans={null} trialDays={7} startOpen />)
    expect(open).toContain('animate-pulse')
    expect(open).not.toContain('data-package=')
  })
})

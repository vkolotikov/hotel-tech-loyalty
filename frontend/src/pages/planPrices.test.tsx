import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import i18n from '../i18n'
import { CurrencyNotice, PlanCurrencyPicker } from './PlanCurrencyPicker'
import { SuitePlans, ProductPackages } from './PackageCards'
import { amounts, cardPrice, planCurrency } from './planPrices'
import { packageWords, suiteFromPrice } from './productPackages'

const t = i18n.getFixedT('en')
const words = packageWords(t)
const plan = {
  slug: 'starter', name: 'Starter', currency: 'usd', monthlyAmount: 14900, yearlyAmount: 149000,
  estimates: { GBP: { monthly_amount: 9536, yearly_amount: 95360 }, EUR: { monthly_amount: 11920, yearly_amount: 119200 } },
}

describe('plan display currency', () => {
  it('starts in GBP and accepts only known saved codes', () => {
    expect([null, 'bogus', 'GBP', 'EUR', 'USD'].map(planCurrency)).toEqual(['GBP', 'GBP', 'GBP', 'EUR', 'USD'])
    const html = renderToStaticMarkup(<PlanCurrencyPicker currency="GBP" selectCurrency={() => {}} />)
    expect(html).toContain('aria-label="Display currency"')
    expect(html.match(/<option/g)).toHaveLength(3)
    expect(html).toContain('value="GBP" selected=""')
  })

  it('shows the server’s starting and monthly prices with the exact native charge', () => {
    expect(suiteFromPrice([plan], 'en', 'GBP')).toBe('£95.36')
    expect(suiteFromPrice([plan], 'en', 'EUR')).toBe('€119.20')
    expect(suiteFromPrice([plan], 'en', 'USD')).toBe('$149')
    const html = renderToStaticMarkup(<SuitePlans startOpen plans={[plan]} currency="GBP" period="MONTHLY" value="starter" trialDays={7} onPeriod={() => {}} onChange={() => {}} />)
    expect(html).toContain('Then from £95.36 a month.')
    expect(html).toContain('Estimates in GBP. Billed in USD.')
    expect(html).toContain('Billed at $149 per month')
  })

  it('uses the annual total before rounding a monthly equivalent and keeps the bill intact', () => {
    const yearly = cardPrice(plan, true, t, 'en', words.billedYearly, 'GBP')
    expect(yearly).toEqual({ price: '£79.47', note: 'About £953.60 per year', charge: 'Billed at $1,490 per year' })
    expect(cardPrice(plan, true, t, 'en', words.billedYearly, 'USD')).toEqual({ price: '$124.17', note: '$1,490 billed yearly', charge: null })
    expect(plan.yearlyAmount).toBe(149000)
  })

  it('shows a product in USD and still bills in EUR', () => {
    const product = { slug: 'content', modules: ['content'], monthly_amount: 8500, yearly_amount: 86700, trial_days: 7, available: true, currency: 'eur',
      estimates: { USD: { monthly_amount: 10625, yearly_amount: 108375 } } }
    const html = renderToStaticMarkup(<ProductPackages startOpen plans={[product]} currency="USD" product="content" brand="Content" trialDays={7} />)
    expect(html).toContain('Then from $106.25 a month.')
    expect(html).toContain('Billed at €85 per month')
  })

  it('never relabels a bill if conversion is unavailable', () => {
    const original = { ...plan, estimates: undefined }
    expect(amounts(original, 'GBP').currency).toBe('usd')
    expect(cardPrice(original, false, t, 'en', words.billedYearly, 'GBP').price).toBe('$149')
    const notice = renderToStaticMarkup(<CurrencyNotice plan={original} currency="GBP" className="" />)
    expect(notice).toContain('GBP rate unavailable. Showing prices in USD.')
    expect(renderToStaticMarkup(<CurrencyNotice plan={plan} currency="USD" className="" />)).toBe('')
  })
})

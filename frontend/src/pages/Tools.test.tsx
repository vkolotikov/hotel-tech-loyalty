import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../i18n'
import { Tools } from './Tools'
import type { ModulePlan } from './productSignup'

vi.mock('../lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => {})), post: vi.fn() } }))

const plan = (slug: string, monthly: number): ModulePlan => ({
  slug, modules: [slug.split('_')[0]], monthly_amount: monthly, yearly_amount: Math.round(monthly * 12 * 0.85), currency: 'eur', trial_days: 7, features: {}, available: true,
})
const all = ['appointments', 'loyalty', 'content', 'crm', 'time'].flatMap(name => [plan(`${name}_lite`, name === 'content' ? 3900 : 4900), plan(name, 8500), plan(`${name}_pro`, 14900)])

function render(plans?: ModulePlan[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  if (plans) client.setQueryData(['modules-catalogue'], { plans, yearly_discount_percent: 15 })
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/tools']}><QueryClientProvider client={client}><Tools /></QueryClientProvider></MemoryRouter>)
  client.clear()
  return html
}

describe('/tools: the five tools sold on their own, on one page (owner 2026-12-04)', () => {
  it('lists every tool with its own trial, sign-in and packages, and the server\'s "from" price', () => {
    const html = render(all)
    expect(html).toContain('Pick the tool you need')
    for (const [name, brand] of [['appointments', 'HexaTech Appointments'], ['loyalty', 'HexaTech Loyalty'], ['content', 'HexaTech Content'], ['crm', 'HexaTech CRM'], ['time', 'HexaTech Time Planner']]) {
      expect(html).toContain(`data-tool="${name}"`)
      expect(html).toContain(brand)
      expect(html).toContain(`href="/${name}/register"`)
      expect(html).toContain(`href="/${name}/login"`)
    }
    expect(html.match(/Start free trial/g)).toHaveLength(5)
    expect(html.match(/aria-expanded="false"[^>]*>See packages/g)).toHaveLength(5)
    expect(html.match(/From €49 a month/g)).toHaveLength(4)
    expect(html.match(/From €39 a month/g)).toHaveLength(1)
    expect(html.match(/7-day free trial, no card needed/g)).toHaveLength(5)
    // The packages stay closed until one tool's are asked for.
    expect(html).not.toContain('data-packages')
    expect(html).toContain('href="/register"')
  })

  it('still offers every trial while the catalogue is being read, with no price of its own', () => {
    const html = render()
    expect(html.match(/Start free trial/g)).toHaveLength(5)
    expect(html).not.toContain('data-from-price')
    expect(html).toContain('data-plan-currency')
    expect(html).not.toMatch(/[€£$]\s*\d/)
  })

  it('uses the server estimates for all five starting prices and keeps the billing currency visible', () => {
    const html = render(all.map(row => ({ ...row, estimates: { GBP: { monthly_amount: 3375 } } })))
    expect(html.match(/From £33.75 a month/g)).toHaveLength(5)
    expect(html).toContain('Estimates in GBP. Billed in EUR.')
  })

  it('offers no trial for a tool the catalogue does not sell', () => {
    const html = render(all.filter(p => !p.slug.startsWith('time')))
    expect(html.match(/Start free trial/g)).toHaveLength(4)
    expect(html).not.toContain('href="/time/register"')
    expect(html).toContain('HexaTech Time Planner cannot be bought online yet.')
    // Its customers can still sign in.
    expect(html).toContain('href="/time/login"')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LoyaltyContext, type LoyaltyContextValue } from '../LoyaltyProvider'
import { OverviewShell } from './OverviewShell'
import type { Bootstrap } from '../lib/types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const options = typeof fallback === 'object' && fallback !== null ? fallback : vars ?? {}
      const text = typeof fallback === 'string' ? fallback : String((fallback as Record<string, unknown> | undefined)?.defaultValue ?? key)
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''))
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))
vi.mock('../../lib/logout', () => ({ logoutAndRedirect: vi.fn() }))
vi.mock('../../i18n', () => ({ SUPPORTED_LANGUAGES: [{ code: 'en', label: 'English' }] }))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null | undefined) => url ?? null }))
const auth = vi.hoisted(() => ({ user: null as null | { user_type: string; workspaces: Record<string, unknown> } }))
vi.mock('../../stores/authStore', () => ({ useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth) }))

afterEach(() => { auth.user = null })

const boot: Bootstrap = {
  name: 'HexaTech Loyalty',
  organization: { id: 16, name: 'Loyal Cafe', industry: 'restaurant' },
  accent: '#7c5cff',
  venue: { timezone: 'Europe/London', timezone_named: true, today: '2026-12-04', currency: 'EUR' },
  features: { campaigns: true, wallet: true, push: true },
  staff: { id: 4, name: 'Anna Owner', role: 'super_admin', can: { award: true, redeem: true, reverse: true, manage_program: true, manage_rewards: true, manage_members: true, view_insights: true, manage_campaigns: true, manage_app: true } },
  programme: { on: true, tiers: [] },
  counts: { members: 0, requests_waiting: 0 },
}

function render(context: Partial<LoyaltyContextValue> = {}) {
  const value: LoyaltyContextValue = { data: boot, isLoading: false, isError: false, error: null, refetch: () => {}, ...context }
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/loyalty']}>
        <Routes>
          <Route path="/loyalty/*" element={<LoyaltyContext.Provider value={value}><OverviewShell><p>page body</p></OverviewShell></LoyaltyContext.Provider>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const ahead = new Date(Date.now() + 5 * 86400000).toISOString()

/**
 * HexaTech Loyalty draws its own frame, not the shared top bar (found in the browser, 2026-12-04: the shared frame's
 * notice was tested and Loyalty showed none). The same notice, from the same hook, in Loyalty's top bar.
 */
describe('the trial notice in Loyalty\'s own frame (owner 2026-12-04)', () => {
  it('says until when the free trial runs, with the way to the packages', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true, trial_end: ahead } } }
    const html = render()
    const bar = html.match(/<a[^>]*data-trial-notice="bar"[^>]*>.*?<\/a>/)?.[0] ?? ''
    expect(bar).toContain('href="/account/products?subscribe=1"')
    expect(bar).toMatch(/Free trial until [\w .]+/)
    expect(bar).toContain('See packages')
    // In the bar, before the search: one line of the frame, not a banner over the page.
    expect(html.indexOf('data-trial-notice="bar"')).toBeLessThan(html.indexOf('l-ov-search'))
    expect(html).toContain('page body')
  })

  it('says nothing once a card is saved, for a trial that is over and for a full customer', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true } } }
    expect(render()).not.toContain('data-trial-notice')
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true, trial_end: new Date(Date.now() - 86400000).toISOString() } } }
    expect(render()).not.toContain('data-trial-notice')
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: false } } }
    expect(render()).not.toContain('data-trial-notice')
  })
})

/**
 * The trial is over and nothing was paid: the subscription check refuses the workspace. Until 2026-12-04 Loyalty's
 * frame answered an owner "Overview could not load. This view is unavailable for your access. Program changes and
 * reports are managed by your workspace owner", with the real reason in small print under a text link.
 */
describe('a plan that is not active, in Loyalty\'s own frame', () => {
  const refused = (code: string) => ({ response: { status: 403, data: { error: code } } })

  it('says so on modules, with the way to start it again and nothing about access', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true } } }
    const html = render({ data: undefined, isError: true, error: refused('subscription_required') })
    const block = html.match(/<div class="l-ov-page" data-lapsed="">.*?<\/div>/)?.[0] ?? ''
    expect(block).toContain('<h1>Your plan is not active</h1>')
    expect(block).toContain('Start it again in Plan &amp; products')
    expect(block).toMatch(/<a class="l-ov-button l-ov-primary[^"]*" href="\/account\/products"[^>]*>Plan &amp; products<\/a>/)
    expect(html).not.toContain('page body')
  })

  it('keeps what it said for a full customer and for a workspace that is switched off', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: false } } }
    const full = render({ data: undefined, isError: true, error: refused('subscription_required') })
    expect(full).not.toContain('data-lapsed')
    expect(full).toContain('Open the full admin')
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true } } }
    const off = render({ data: undefined, isError: true, error: refused('workspace_disabled') })
    expect(off).not.toContain('data-lapsed')
    expect(off).toContain('HexaTech Loyalty has been switched off for your organisation')
    expect(off).toContain('href="/account/products"')
  })
})

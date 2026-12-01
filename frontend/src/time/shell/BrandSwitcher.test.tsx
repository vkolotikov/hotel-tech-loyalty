import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TimeContext } from '../TimeProvider'
import type { Bootstrap, BrandsAnswer } from '../lib/types'
import { BrandsSection } from '../settings/BrandsSection'
import { BrandsField, OthersCard } from '../team/BrandControls'
import { BrandSwitcher } from './BrandSwitcher'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en-GB' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null) => url }))

const BRANDS = [
  { id: 23, name: 'Card Works', is_default: true, color: '#7c5cff', logo: null },
  { id: 31, name: 'Card Academy', is_default: false, color: null, logo: null },
]
const can = { plan_team: true, edit_people: true, team_buckets: true, manage_settings: true, manage_templates: true }
const boot = (extra: Partial<Bootstrap> = {}): Bootstrap => ({
  name: 'HexaTech Time Planner',
  organization: { id: 19, name: 'Kolotikovs', industry: 'services' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-12-01' },
  features: { time_management: true, voice: false },
  ai: { status: 'ok', percent: 10, ready: true, state: 'ready' },
  staff: { id: 3, key: 'u3', name: 'Maria', role: 'manager', can },
  settings: { window: { start: '09:00', end: '18:00' }, minutes_per_day: 480, days_per_week: 5, groups: [], channels: [] },
  counts: { today_open: 0, overdue: 0, pool: 0 },
  ...extra,
})
const ANSWER: BrandsAnswer = {
  brands: [{ ...BRANDS[0], setup: 'shared', tasks: 12 }, { ...BRANDS[1], setup: 'own', tasks: 3 }],
  unbranded: { tasks: 40, templates: 2 },
}

function render(node: ReactElement, data: Bootstrap) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['time', 'brands'], ANSWER)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TimeContext.Provider value={{ data, isLoading: false, isError: false, error: null, refetch: () => {} }}>{node}</TimeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const person = (brands: number[], userId: number | null = 9) => ({
  key: 'u9', user_id: userId, staff_id: 4, name: 'Anna Berzina', role: 'staff', department: null, manager: false, avatar_url: null, has_account: userId !== null,
  profile: { skills: null, knowledge: '', work_start: null, work_end: null, work_days: null, break_minutes: 0, brands },
  prefers: { groups: [], tasks: [] }, experience: { done: 0, on_time: 0, groups: {} }, today: null,
})

describe('brands in the planner', () => {
  it('leaves the organisation’s name where there is one brand, or none listed', () => {
    expect(render(<BrandSwitcher />, boot())).toBe('<span class="truncate text-a-text-2">Kolotikovs</span>')
    expect(render(<BrandSwitcher />, boot({ brands: [BRANDS[0]], all_brands: true, brand_id: null }))).toContain('Kolotikovs')
  })

  it('offers the switcher with several brands, named for what it shows', () => {
    const all = render(<BrandSwitcher />, boot({ brands: BRANDS, all_brands: true, brand_id: null }))
    expect(all).toMatch(/^<div data-brand-switcher="" data-brand="all"/)
    expect(all).toMatch(/aria-haspopup="listbox" aria-expanded="false" aria-label="Brand: All brands\. Choose another"/)
    expect(all).not.toContain('role="listbox"')
    // The brand the server scoped the answer to is the one named, with its initial over its colour.
    const one = render(<BrandSwitcher />, boot({ brands: BRANDS, all_brands: true, brand_id: 23 }))
    expect(one).toMatch(/data-brand="23"/)
    expect(one).toMatch(/aria-label="Brand: Card Works\. Choose another"/)
    expect(one).toMatch(/box-shadow:inset 0 -3px 0 #7c5cff[^>]*>C<\/span><span class="truncate">Card Works/)
  })

  it('lists each brand’s set-up and the work without a brand, offered to the brand on screen', () => {
    const html = render(<BrandsSection />, boot({ brands: BRANDS, all_brands: true, brand_id: 31 }))
    expect(html).toMatch(/data-brand-row="23" data-setup="shared".*Card Works.*Tasks: 12/)
    expect(html).toMatch(/data-brand-row="31" data-setup="own".*Card Academy.*Tasks: 3/)
    // Each brand's choice is a segmented control named for the brand.
    expect(html).toMatch(/aria-label="Set-up of Card Academy"/)
    expect(html).toContain('Tasks: 40 · Templates: 2')
    expect(html).toMatch(/data-unbranded="42"/)
    expect(html).toMatch(/<option value="31" selected="">Card Academy<\/option>/)
    expect(html).toContain('href="/time/team"')
  })

  it('shows a person’s brands to a manager of several, every brand where none is chosen', () => {
    const several = boot({ brands: BRANDS, all_brands: true, brand_id: null })
    const every = render(<BrandsField person={person([])} />, several)
    expect(every).toMatch(/aria-pressed="true"[^>]*>.*?Every brand/)
    expect(every).toMatch(/data-person-brand="23" aria-pressed="false"/)
    const one = render(<BrandsField person={person([31])} />, several)
    expect(one).toMatch(/data-person-brand="31" aria-pressed="true"/)
    expect(one).toMatch(/<button type="button" aria-pressed="false"[^>]*>.*?Every brand/)
    // Not for one brand, a name without an account, or someone who may not edit people.
    expect(render(<BrandsField person={person([])} />, boot({ brands: [BRANDS[0]] }))).toBe('')
    expect(render(<BrandsField person={person([], null)} />, several)).toBe('')
    expect(render(<BrandsField person={person([])} />, { ...several, staff: { ...several.staff, can: { ...can, edit_people: false } } })).toBe('')
  })

  it('offers the people who are not in the chosen brand’s planner, and nothing under all brands', () => {
    const others = [{ key: 'u9', user_id: 9, name: 'Anna Berzina', has_account: true, brands: [31] }, { key: 'n:Cleaner', user_id: null, name: 'Cleaner', has_account: false, brands: [] }]
    const html = render(<OthersCard others={others} />, boot({ brands: BRANDS, all_brands: true, brand_id: 23 }))
    expect(html).toContain('Not in Card Works yet')
    expect(html).toMatch(/Anna Berzina.*Add to Card Works/)
    expect(html).not.toContain('Cleaner')
    expect(render(<OthersCard others={others} />, boot({ brands: BRANDS, all_brands: true, brand_id: null }))).toBe('')
    expect(render(<OthersCard others={[]} />, boot({ brands: BRANDS, all_brands: true, brand_id: 23 }))).toBe('')
  })
})

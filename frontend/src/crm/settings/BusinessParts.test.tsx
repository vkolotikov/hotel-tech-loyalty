import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { CrmContext } from '../CrmProvider'
import { brandParam } from '../lib/brand'
import type { Bootstrap } from '../lib/types'
import type { MailConnection } from '../mail/mailConnectionLogic'
import type { EmailSettings, EmailSettingsAnswer } from '../sales/emailSettingsLogic'
import type { Lessons } from '../sales/lessonLogic'
import type { CaptureData, Profile } from '../sales/salesProfile'
import { AssistantPage } from '../assistant/AssistantPage'
import { IntegrationsPage } from '../integrations/IntegrationsPage'
import { BUSINESS_PARTS, SETTINGS_TABS, businessLink, mailboxMark } from './lists'
import { SaveBar } from './parts'
import { anyUnsaved } from './unsaved'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown> | string) => args && typeof args === 'object' ? `${key} ${Object.values(args).join('/')}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null | undefined) => url ?? null }))

const boot = {
  name: 'HexaTech CRM', organization: { id: 7, name: 'Studio', industry: 'retail' }, accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-12-05', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 1, name: 'Maria', role: 'manager', can: { manage_bot: true, manage_widget: true, manage_pipelines: true, manage_canned: true, manage_team: true, delete_records: true, manage_integrations: true } },
  widget: null, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { done: 6, total: 6, complete: true },
} as Bootstrap

const STEPS = { company: ['name', 'website', 'overview'], market: ['usp', 'markets'], services: ['offerings', 'terms', 'goal'] }
const profile: Profile = {
  brand: { id: 1, name: 'Studio' }, steps: STEPS, fields: {}, manual: { overview: 'We print cards.', offerings: 'Cards', terms: 'Net 30' },
  inherited: { usp: 'Fast' }, defaults: {}, sources: {}, revision: 3,
}
const defaults: EmailSettings = {
  model: 'gpt-6.2-sol', effort: 'high', speed: 'fast', length: 'as_instructed', formality: 'as_customer', greeting: 'as_customer', language: 'customer',
  price_policy: 'state_supported', follow_up_after_days: 3, open_points_named: 3, closing_line: '', always_mention: '', never_say: [],
}
const settings = (over: Partial<EmailSettings> = {}): EmailSettingsAnswer => ({
  brand: { id: 1, name: 'Studio' }, settings: { ...defaults, ...over }, defaults,
  options: {
    models: [{ id: 'gpt-6.2-sol', input: 2, output: 10 }], efforts: ['low', 'high'], speeds: ['fast', 'standard'], lengths: { as_instructed: null, brief: [60, 120] },
    formalities: ['as_customer', 'formal'], greetings: ['as_customer', 'first_name'], languages: ['customer', 'en'], price_policies: ['state_supported', 'link_only'],
  },
  limits: { follow_up_after_days: [2, 14], open_points_named: [1, 3], closing_line: 160, always_mention: 300, never_say: 10, phrase: 60 },
})
const lessons: Lessons = { brand: { id: 1, name: 'Studio' }, limit: 40, length: 240, lessons: [
  { id: 1, text: 'Lead with the price and the production time.', source: 'comment', is_active: true, inquiry_id: 9, created_at: null },
  { id: 2, text: 'Never list more than three open points.', source: 'manual', is_active: true, inquiry_id: null, created_at: null },
] }
const mailbox = (over: Partial<MailConnection> = {}): MailConnection => ({
  brand: { id: 1, name: 'Studio' }, can_connect: true, mailboxes_listed: true, mailboxes: [],
  connection: { driver: 'bridge', mailbox: 'sales@studio.example.test', is_active: true, last_synced_at: '2026-12-04T09:30:00Z', offered: true, updated_at: '2026-12-01T08:00:00Z' },
  ...over,
})

function render(at: string, seed: { settings?: EmailSettingsAnswer; mailbox?: MailConnection | null; canEdit?: boolean } = {}) {
  const data = seed.canEdit === false ? { ...boot, staff: { ...boot.staff, can: { ...boot.staff.can, manage_integrations: false } } } : boot
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const brand = brandParam()
  client.setQueryData<Profile>(['crm', 'sales-profile', brand, null], profile)
  client.setQueryData<CaptureData>(['crm', 'sales-profile-capture', brand, 1], { capture: null, limits: { count: 5, each_bytes: 1, total_bytes: 5, extensions: ['pdf'] } })
  client.setQueryData<EmailSettingsAnswer>(['crm', 'email-settings', brand, null], seed.settings ?? settings())
  client.setQueryData<Lessons>(['crm', 'email-lessons', brand, null], lessons)
  if (seed.mailbox !== null) client.setQueryData<MailConnection>(['crm', 'mail-connection', brand, null], seed.mailbox ?? mailbox())
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <CrmContext.Provider value={{ data, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          {at.startsWith('/crm/integrations') ? <IntegrationsPage /> : <AssistantPage />}
        </CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** One part's tab in a section's list, and one section's tile. */
const tab = (html: string, part: string) => new RegExp(`<button[^>]*data-part="${part}"[^>]*>.*?</button>`, 's').exec(html)?.[0] ?? ''
const tile = (html: string, section: string) => new RegExp(`<button[^>]*data-section="${section}"[^>]*>.*?</button>`, 's').exec(html)?.[0] ?? ''

describe('the business and email set-up, on the AI assistant\'s page and Integrations (owner 2026-12-06)', () => {
  it('opens the AI assistant on the business profile, with how far it is on its tile', () => {
    const html = render('/crm/assistant')
    expect(tile(html, 'business')).toContain('aria-selected="true"')
    // Five of the eight fields hold something the AI can use: three of the CRM's own, Content Planner's and the name.
    expect(tile(html, 'business')).toContain('crm.assistant.fact.filled')
    expect(tile(html, 'business')).toContain('bg-a-st-pending')
    expect(html).toContain('data-profile-editor')
    expect(html).not.toContain('data-settings-state')
    expect(html).not.toContain('data-mail-state')
  })

  it('keeps settings and lessons beside the manager’s mailbox review', () => {
    const html = render('/crm/assistant?tab=email')
    expect(html.match(/data-part="/g)).toHaveLength(3)
    expect(tab(html, 'learning')).toContain('crm.learning.title')
    const staff = render('/crm/assistant?tab=email&part=learning', { canEdit: false })
    expect(staff).not.toContain('data-part="learning"')
    expect(tab(staff, 'settings')).toContain('aria-selected="true"')
    expect(tab(html, 'settings')).toContain('aria-selected="true"')
    expect(tab(html, 'settings')).toContain('crm.sales.email_settings.default_badge')
    expect(tab(html, 'lessons')).toMatch(/>2<\/span>/)
    expect(tile(html, 'email')).toContain('crm.assistant.fact.defaults')
    expect(tile(html, 'email')).toContain('crm.assistant.fact.defaults · crm.assistant.fact.lessons')
    expect(html).toContain('data-settings-state="default"')
    expect(html).not.toContain('data-profile-editor')

    const changed = render('/crm/assistant?tab=email', { settings: settings({ effort: 'low', closing_line: 'Kind regards' }) })
    expect(tab(changed, 'settings')).toMatch(/>2<\/span>/)
    expect(tile(changed, 'email')).toContain('crm.assistant.fact.changed')
    expect(changed).toContain('data-settings-state="changed"')

    const learned = render('/crm/assistant?tab=email&part=lessons')
    expect(tab(learned, 'lessons')).toContain('aria-selected="true"')
    expect(learned).toContain('Lead with the price and the production time.')
  })

  it('puts the mailbox on Integrations, its state on the tile, and none where the mail service is not the organisation\'s', () => {
    expect(mailboxMark('connected')).toEqual({ tone: 'success', word: 'connected' })
    expect(mailboxMark('off')).toEqual({ tone: 'pending', word: 'off' })
    expect(mailboxMark('none')).toEqual({ tone: 'neutral', word: 'none' })
    expect(mailboxMark('unavailable')).toBeNull()
    const html = render('/crm/integrations')
    expect(tile(html, 'mailbox')).toContain('aria-selected="true"')
    expect(tile(html, 'mailbox')).toContain('crm.mail.connection.state.connected')
    expect(tile(html, 'mailbox')).toContain('bg-a-st-confirmed')
    expect(html).toContain('data-mail-state')
    const none = render('/crm/integrations?tab=mailbox', { mailbox: mailbox({ connection: null }) })
    expect(tile(none, 'mailbox')).toContain('crm.mail.connection.state.none')
    expect(none).toContain('data-mail-state="none"')
    const off = render('/crm/integrations', { mailbox: mailbox({ can_connect: false, connection: null }) })
    expect(tile(off, 'mailbox')).not.toContain('crm.mail.connection.state.')
    expect(tile(off, 'mailbox')).toContain('crm.integrations.fact.mailbox_off')
    // Before the answer is in, the tile simply has no state yet.
    expect(tile(render('/crm/integrations', { mailbox: null }), 'mailbox')).not.toContain('rounded-full bg-a-')
  })

  it('addresses each place for a link from elsewhere, a lead\'s own brand by name', () => {
    expect(BUSINESS_PARTS).toEqual(['profile', 'email', 'lessons', 'mailbox'])
    expect(SETTINGS_TABS).toEqual(['pipelines', 'fields', 'canned', 'templates', 'account'])
    expect(businessLink()).toBe('/crm/assistant?tab=business')
    expect(businessLink('profile', 23)).toBe('/crm/assistant?tab=business&for_brand=23')
    expect(businessLink('lessons', 23)).toBe('/crm/assistant?tab=email&part=lessons&for_brand=23')
    expect(businessLink('email')).toBe('/crm/assistant?tab=email')
    expect(businessLink('mailbox', null)).toBe('/crm/integrations?tab=mailbox')
  })

  it('asks before an unsaved edit is left, on every page that holds one', () => {
    for (const file of ['../assistant/AssistantPage.tsx', '../integrations/IntegrationsPage.tsx', 'SettingsPage.tsx']) {
      const page = fs.readFileSync(path.resolve(__dirname, file), 'utf8')
      expect(page, file).toMatch(/if \(next === tab \|\| !guard\(\)\) return/)
      expect(page, file).toContain('<UnsavedProvider>')
    }
    expect(anyUnsaved(new Map())).toBe(false)
    expect(anyUnsaved(new Map([['profile', false]]))).toBe(false)
    expect(anyUnsaved(new Map([['profile', false], ['email-settings', true]]))).toBe(true)
  })
})

describe('the save bar', () => {
  const bar = (props: Partial<Parameters<typeof SaveBar>[0]> = {}) => renderToStaticMarkup(<SaveBar dirty valid busy={false} onDiscard={() => {}} {...props} />)

  it('is there only while something changed, and says how much', () => {
    expect(bar({ dirty: false })).toBe('')
    expect(bar()).toContain('crm.settings.unsaved')
    expect(bar({ count: 3 })).toContain('crm.settings.unsaved_count 3/')
    expect(bar({ count: 3 })).toContain('data-save-bar')
    expect(bar({ count: 3, valid: false })).toContain('crm.settings.fix_first')
    expect(bar({ count: 3, valid: false })).not.toContain('crm.settings.unsaved_count')
  })

  it('submits its form when it sits inside one, and keeps Discard when saving is blocked', () => {
    expect(bar({ submit: true })).toMatch(/<button[^>]*type="submit"[^>]*>crm\.common\.save<\/button>/)
    expect(bar()).not.toContain('type="submit"')
    const blocked = bar({ submit: true, blocked: true })
    expect(blocked).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>crm\.common\.save<\/button>/)
    const discard = /<button[^>]*>crm\.settings\.discard<\/button>/.exec(blocked)?.[0] ?? ''
    expect(discard).toContain('type="button"')
    expect(discard).not.toContain('disabled=""')
    expect(bar({ valid: false })).toMatch(/<button[^>]*disabled=""[^>]*>crm\.common\.save<\/button>/)
  })
})

describe('settings.css', () => {
  const css = fs.readFileSync(path.resolve(__dirname, 'settings.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  it('scopes every rule under [data-crm] and names its own classes and keyframes crm-set-*', () => {
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(Boolean)
    const rules = selectors.filter(selector => !selector.startsWith('@') && !/^(?:from|to|\d+%)(?:\s*,\s*(?:from|to|\d+%))*$/.test(selector))
    expect(rules.length).toBeGreaterThan(3)
    for (const selector of rules) {
      for (const part of selector.split(',')) expect(part.trim(), selector).toMatch(/^\[data-crm\]/)
    }
    for (const name of [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1])) expect(name).toMatch(/^crm-set-/)
    for (const name of [...css.matchAll(/\.(crm-[\w-]+)/g)].map(m => m[1])) expect(name).toMatch(/^crm-set-/)
  })

  it('stops the one motion that never ends by itself under reduced motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? ''
    expect(reduced).toMatch(/\[data-crm\] \.crm-set-sweep\s*\{[^}]*animation:\s*none/)
    // Every animation that loops is in that block.
    const endless = [...css.matchAll(/\[data-crm\] (\.[\w-]+)[^{}]*\{[^}]*animation:[^;]*infinite/g)].map(m => m[1])
    expect(endless).toEqual(['.crm-set-sweep'])
    for (const selector of endless) expect(reduced).toContain(selector)
  })
})

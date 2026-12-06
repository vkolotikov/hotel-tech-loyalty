import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { CrmContext } from '../CrmProvider'
import { brandParam } from '../lib/brand'
import type { Bootstrap } from '../lib/types'
import { ProfileEditor } from './ProfileEditor'
import type { Capture, CaptureData, Profile } from './salesProfile'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown> | string) => args && typeof args === 'object' ? `${key} ${Object.values(args).join('/')}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null | undefined) => url ?? null }))

const STEPS = {
  company: ['name', 'website', 'overview', 'values'],
  market: ['usp', 'audiences', 'markets', 'positioning'],
  services: ['offerings', 'proof', 'terms', 'voice', 'guidelines', 'next_step', 'goal', 'email_instructions'],
}
const ALL = [...STEPS.company, ...STEPS.market, ...STEPS.services]

const boot = {
  name: 'HexaTech CRM', organization: { id: 7, name: 'Studio', industry: 'retail' }, accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-12-05', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 1, name: 'Maria', role: 'manager', can: { manage_bot: true, manage_widget: true, manage_pipelines: true, manage_canned: true, manage_team: true, delete_records: true, manage_integrations: true } },
  widget: null, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { done: 6, total: 6, complete: true },
} as Bootstrap

/** A brand whose every field a manager wrote by hand. */
function written(): Profile {
  const manual = Object.fromEntries(ALL.map(key => [key, key === 'website' ? 'https://cards.example' : `Our own ${key}.`]))
  return {
    brand: { id: 23, name: 'Cards' }, steps: STEPS, fields: manual, manual, inherited: {}, defaults: {}, sources: {},
    shareable: ['overview', 'offerings', 'terms'], shared_fields: ['overview'], knowledge: { answers: 4, documents: 1 }, revision: 9,
  }
}

/** A brand that holds its name and nothing else. */
function bare(): Profile {
  return { brand: { id: 42, name: 'Academy' }, steps: STEPS, fields: {}, manual: {}, inherited: {}, defaults: {}, sources: {}, shareable: ['overview'], shared_fields: [], revision: 1 }
}

const limits = { count: 5, each_bytes: 1000, total_bytes: 5000, extensions: ['pdf'] }

function render(profile: Profile, capture: Capture | null, canEdit = true, features: Partial<Bootstrap['features']> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData<Profile>(['crm', 'sales-profile', brandParam(), null], profile)
  client.setQueryData<CaptureData>(['crm', 'sales-profile-capture', brandParam(), profile.brand.id], { capture, limits })
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/crm/settings?tab=business']}>
        <CrmContext.Provider value={{ data: { ...boot, features: { ...boot.features, ...features } }, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <ProfileEditor canEdit={canEdit} />
        </CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** One field's markup: from its own wrapper to the next field's (or the group's end). */
function fieldOf(html: string, name: string): string {
  const from = html.indexOf(`data-field="${name}"`)
  if (from < 0) return ''
  const next = html.indexOf('data-field="', from + 12)
  const end = html.indexOf('</section>', from)
  return html.slice(from, next > 0 && next < end ? next : end)
}

describe('the business profile editor', () => {
  it('shows every field at once, in three groups, each with how far it is, and nothing to save until something changes', () => {
    const html = render(written(), null)
    for (const key of ALL) expect(fieldOf(html, key), key).toContain(`crm.sales.profile.fields.${key}`)
    expect(html.match(/data-group="/g)).toHaveLength(3)
    expect(html).toContain('data-profile-grid="all"')
    expect(html).toContain('crm.wizard.progress 16/16')
    expect(html).toContain('crm.wizard.progress 4/4')
    expect(html).toContain('crm.wizard.progress 8/8')
    // What the AI does with a field is its (i); where the field stands is a mark before its label.
    expect(fieldOf(html, 'terms')).toContain('aria-label="crm.sales.profile.use.terms"')
    expect(fieldOf(html, 'terms')).toContain('data-state="filled"')
    expect(fieldOf(html, 'terms')).toContain('crm.sales.profile.state.filled')
    expect(fieldOf(html, 'terms')).toContain('Our own terms.')
    // A fact visitors may be told carries its switch; the others do not.
    expect(fieldOf(html, 'overview')).toContain('crm.sales.profile.share')
    expect(fieldOf(html, 'voice')).not.toContain('crm.sales.profile.share')
    expect(html).toContain('crm.sales.profile.fill_ai')
    expect(html).not.toContain('data-save-bar')
    expect(html).not.toContain('data-capture')
    expect(html).not.toContain('data-suggestion')
  })

  it('reads as complete when a manager wrote every field: old suggestions are one calm line and a chip beside the field', () => {
    const capture: Capture = { id: 'c1', status: 'ready', warnings: ['capture_web_unverified'], fields: {
      terms: { value: 'Payment within 30 days.', sources: [{ type: 'website', title: 'Terms page', url: 'https://cards.example/terms' }] },
      usp: { value: 'A different promise.', sources: [] },
      overview: { value: 'Our own overview.', sources: [] },
    } }
    const html = render(written(), capture)
    expect(html).toContain('crm.wizard.progress 16/16')
    expect(html).toContain('data-capture="ready" data-weight="quiet"')
    expect(html).toContain('crm.wizard.suggestion_count 2')
    expect(html).toContain('crm.wizard.review_suggestions')
    expect(html).toContain('crm.sales.profile.dismiss_all')
    // Nothing is empty, so nothing offers to fill, and the capture's warnings stay with the panel.
    expect(html).not.toContain('crm.wizard.fill_empty')
    expect(html).not.toContain('capture_web_unverified')
    // Beside a filled field a suggestion is a chip that opens: the AI's text is not on the page until then.
    expect(html.match(/data-open="false"/g)).toHaveLength(2)
    expect(html).not.toContain('data-open="true"')
    expect(fieldOf(html, 'terms')).toContain('data-suggestion="terms" data-open="false"')
    expect(fieldOf(html, 'terms')).toContain('aria-expanded="false"')
    expect(fieldOf(html, 'terms')).toContain('aria-label="crm.sales.profile.suggestion_show crm.sales.profile.fields.terms"')
    expect(html).not.toContain('Payment within 30 days.')
    expect(html).not.toContain('crm.sales.profile.use_it')
    // A suggestion that says what the field already holds is not offered at all.
    expect(fieldOf(html, 'overview')).not.toContain('data-suggestion')
    expect(html).not.toContain('data-save-bar')
    // Nothing is missing, so nothing offers the way to what is.
    expect(html).not.toContain('crm.sales.profile.first_empty')
  })

  it('puts a suggestion open under an empty field, to use or to dismiss, and offers to fill the empty ones', () => {
    const capture: Capture = { id: 'c2', status: 'ready', warnings: ['capture_web_unverified'], fields: {
      overview: { value: 'We teach.', sources: [{ type: 'attachment', title: 'brochure.pdf' }] },
      name: { value: 'Hexa Academy Ltd', sources: [] },
    } }
    const html = render(bare(), capture)
    expect(html).toContain('crm.wizard.progress 1/16')
    // While a field is empty the summary offers the way to the first one.
    expect(html).toContain('crm.sales.profile.first_empty')
    expect(html).toContain('data-capture="ready" data-weight="fill"')
    expect(html).toMatch(/crm\.wizard\.fill_empty<span[^>]*>1<\/span>/)
    expect(html).toContain('crm.wizard.errors.capture_web_unverified')
    const overview = fieldOf(html, 'overview')
    expect(overview).toContain('data-state="empty"')
    expect(overview).toContain('data-suggestion="overview" data-open="true"')
    expect(overview).toContain('We teach.')
    expect(overview).toContain('brochure.pdf')
    expect(overview).toContain('aria-label="crm.wizard.use_field crm.sales.profile.fields.overview"')
    expect(overview).toContain('aria-label="crm.sales.profile.dismiss_field crm.sales.profile.fields.overview"')
    // The name holds the brand's own name: the suggestion beside it stays a chip, and "fill the empty ones" leaves it.
    expect(fieldOf(html, 'name')).toContain('data-state="brand"')
    expect(fieldOf(html, 'name')).toContain('data-suggestion="name" data-open="false"')
    expect(html).not.toContain('Hexa Academy Ltd')
  })

  it('shows a reading in progress and holds its suggestions back until it is done', () => {
    const html = render(bare(), { id: 'c3', status: 'running', fields: { overview: { value: 'Half read.', sources: [] } } })
    expect(html).toContain('data-capture="running"')
    expect(html).toContain('crm.wizard.capturing')
    expect(html).toContain('crm.sales.profile.capturing_line')
    expect(html).not.toContain('data-suggestion')
    expect(html).not.toContain('Half read.')
  })

  it('says why a reading failed, with the way back to the sources and a way to clear it', () => {
    const html = render(bare(), { id: 'c4', status: 'failed', error: 'capture_timed_out' })
    expect(html).toContain('crm.wizard.errors.capture_timed_out')
    expect(html).toContain('crm.sales.profile.open_sources')
    expect(html).toContain('crm.sales.profile.dismiss')
    expect(html).not.toContain('data-capture="ready"')
  })

  it('gives staff the profile to read: no Fill with AI, no suggestions, nothing to change', () => {
    const capture: Capture = { id: 'c5', status: 'ready', fields: { terms: { value: 'Payment within 30 days.', sources: [] } } }
    const html = render(written(), capture, false)
    expect(html).toContain('crm.sales.profile.read_only')
    expect(html).toContain('Our own terms.')
    expect(html).toMatch(/<textarea[^>]*readOnly=""/)
    for (const control of ['crm.sales.profile.fill_ai', 'data-suggestion', 'data-capture', 'crm.sales.profile.dismiss', 'data-save-bar', 'crm.wizard.restore_planner', 'crm.sales.profile.first_empty']) {
      expect(html, control).not.toContain(control)
    }
    expect(fieldOf(html, 'overview')).toMatch(/<input[^>]*disabled=""[^>]*>|<button[^>]*disabled=""/)
  })

  it('keeps the website chat\'s goal and its switches away from an organisation without the chat', () => {
    const html = render(written(), { id: 'c6', status: 'ready', fields: { goal: { value: 'Book a call.', sources: [] } } }, true, { chatbot: false })
    expect(html).not.toContain('data-field="goal"')
    expect(html).not.toContain('crm.sales.profile.share')
    expect(html).not.toContain('data-suggestion')
    expect(html).not.toContain('crm.wizard.open_knowledge')
    expect(html).toContain('crm.wizard.progress 7/7')
  })

  it('says where a value comes from when the CRM holds none of its own', () => {
    const profile = { ...bare(), inherited: { overview: 'From the planner.' }, defaults: { website: 'https://academy.example' } }
    const html = render(profile, null)
    expect(fieldOf(html, 'overview')).toContain('data-state="planner"')
    expect(fieldOf(html, 'overview')).toContain('crm.sales.profile.planner')
    expect(fieldOf(html, 'overview')).toContain('From the planner.')
    expect(fieldOf(html, 'website')).toContain('data-state="brand"')
    expect(fieldOf(html, 'website')).toContain('crm.sales.profile.state_short.brand')
    expect(fieldOf(html, 'values')).toContain('data-state="empty"')
  })

  it('keeps the panel and the confirmation outside the form, so Enter in them never saves the profile', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'ProfileEditor.tsx'), 'utf8')
    const form = source.slice(source.indexOf('<form'), source.indexOf('</form>'))
    expect(form).toContain('<SaveBar')
    expect(form).not.toContain('<SidePanel')
    expect(form).not.toContain('<Confirm')
    expect(source.slice(source.indexOf('</form>'))).toContain('<SidePanel')
    // Setting a suggestion aside is the server's, through the workspace's own client: nothing is kept on the device.
    expect(source).toMatch(/send<CaptureData>\('delete', `crm\/sales-profile\/capture\$\{scope\}`, call\)/)
    expect(source).not.toMatch(/localStorage|sessionStorage/)
  })
})

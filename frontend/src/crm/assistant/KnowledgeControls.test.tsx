import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CrmContext } from '../CrmProvider'
import type { Bootstrap } from '../lib/types'
import { AnswerControls } from './AnswerControls'
import { AssistantPage } from './AssistantPage'
import { itemForm, itemProblems } from './knowledge'
import { KNOWLEDGE_KEY } from './queries'
import type { KnowledgeControls, KnowledgeItem } from './types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en-GB' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null | undefined) => url ?? null }))

/**
 * The four controls of a knowledge answer on the screen (owner 2026-12-05): what a row of the Knowledge tab says
 * of them, the chip that shows the expired answers, and the fields of the answer's form.
 */
const boot: Bootstrap = {
  name: 'HexaTech CRM',
  organization: { id: 7, name: 'Hexa Academy', industry: 'education' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-12-05', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 1, name: 'Maria', role: 'manager', can: { manage_bot: true, manage_widget: true, manage_pipelines: true, manage_canned: true, manage_team: true, delete_records: true } },
  widget: { key: 'k', active: true },
  counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 },
  setup: { done: 2, total: 6, complete: false },
}
const controls: KnowledgeControls = { markets: ['DE', 'EE', 'GB', 'LV'], markets_max: 40, use_in: ['all', 'email', 'chat'] }
const answer = (id: number, question: string, more: Partial<KnowledgeItem> = {}): KnowledgeItem => ({
  id, question, answer: 'An answer.', category_id: null, keywords: [], priority: 0, use_count: 0, is_active: true,
  markets: [], use_in: 'all', always_in_emails: false, valid_from: null, valid_until: null, validity: 'current', ...more,
})
const items = [
  answer(1, 'Who leads the training?'),
  answer(2, 'How much is a private lecture in London?', { markets: ['GB'] }),
  answer(3, 'How much is a private lecture in Riga?', { markets: ['LV', 'EE', 'DE'], use_in: 'email', always_in_emails: true }),
  answer(4, 'Is somebody online now?', { use_in: 'chat' }),
  answer(5, 'What does the autumn course cost?', { valid_until: '2026-11-30', validity: 'expired' }),
  answer(6, 'What does the spring course cost?', { valid_from: '2027-03-01', validity: 'upcoming' }),
]

function page(seed: unknown): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData([...KNOWLEDGE_KEY, 'items'], seed)
  client.setQueryData([...KNOWLEDGE_KEY, 'categories'], [])
  client.setQueryData([...KNOWLEDGE_KEY, 'documents'], [])
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/crm/assistant?tab=knowledge']}>
        <CrmContext.Provider value={{ data: boot, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <AssistantPage />
        </CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('the Knowledge tab with the controls', () => {
  it('says under an answer what its controls hold, and nothing under an answer with none', () => {
    const html = page({ items, controls, today: '2026-12-05' })
    for (const question of items.map(item => item.question)) expect(html).toContain(question)
    // The markets by name: the first two, then how many more, and all of them on hover.
    expect(html).toContain('United Kingdom')
    expect(html).toContain('Latvia, Estonia +1')
    expect(html).toContain('title="Markets: Latvia, Estonia, Germany"')
    expect(html.match(/Emails only/g)).toHaveLength(1)
    expect(html.match(/Chat only/g)).toHaveLength(1)
    expect(html.match(/In every email/g)).toHaveLength(1)
    expect(html).toContain('title="Valid until 30 Nov 2026"')
    expect(html).toContain('title="Valid from 1 Mar 2027"')
    expect(html.match(/>Upcoming</g)).toHaveLength(1)
    // Used: switched on and inside its dates. The expired and the upcoming answer are listed, and not counted.
    expect(html).toContain('4 of 6 in use')
    expect(html).toMatch(/Answers<\/span><span[^>]*>6<\/span>/)
    // The chip that shows the expired answers alone, with how many there are.
    expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>(?:<svg[^>]*>.*?<\/svg>)?Expired: 1<\/button>/)
  })

  it('reads the plain list too, and offers no Expired chip while nothing has expired', () => {
    const html = page([items[0], { id: 9, question: 'Is there parking?', answer: 'Yes.', category_id: null, keywords: null, priority: 0, use_count: 3, is_active: true }])
    expect(html).toContain('Is there parking?')
    expect(html).toContain('2 of 2 in use')
    expect(html).not.toContain('Expired')
    expect(html).not.toContain('Emails only')
  })
})

describe('the controls in the answer\'s form', () => {
  const form = (more: Partial<KnowledgeItem> = {}) => itemForm(answer(1, 'Q', more))
  const render = (value: ReturnType<typeof form>, offered: KnowledgeControls | null = controls) =>
    renderToStaticMarkup(<AnswerControls form={value} onChange={() => {}} controls={offered} problems={itemProblems(value)} />)

  it('offers every market until one is chosen, the server\'s countries by name, the three channels, the pin and the two days', () => {
    const html = render(form())
    expect(html).toContain('Where and when it is used')
    expect(html).toContain('Every market')
    expect(html).toContain('<option value="" selected="">Add a market</option><option value="EE">Estonia</option><option value="DE">Germany</option><option value="LV">Latvia</option><option value="GB">United Kingdom</option>')
    for (const word of ['Use in', 'All', 'Emails', 'Website chat', 'Email drafts and inbox reply drafts', 'Always include in emails', 'Valid from', 'Valid until']) expect(html).toContain(word)
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html.match(/type="date"/g)).toHaveLength(2)
    expect(html).not.toContain('The last day cannot be before the first.')
  })

  it('shows the chosen markets as chips that can be removed, and takes them off the list', () => {
    const html = render(form({ markets: ['LV', 'EE'] }))
    expect(html).not.toContain('Every market')
    expect(html).toContain('aria-label="Remove Latvia"')
    expect(html).toContain('aria-label="Remove Estonia"')
    expect(html).not.toContain('<option value="LV">')
    expect(html).toContain('<option value="GB">United Kingdom</option>')
  })

  it('stops at the most markets the server takes, and offers none where the server sent no countries', () => {
    const full = render(form({ markets: ['LV', 'EE'] }), { ...controls, markets_max: 2 })
    expect(full).toMatch(/<select disabled=""/)
    expect(full).toContain('At most 2 markets.')
    const bare = render(form({ markets: ['LV'] }), null)
    expect(bare).toContain('aria-label="Remove Latvia"')
    expect(bare).not.toContain('<select')
  })

  it('switches the pin off for an answer used in the website chat only, and says why', () => {
    const chat = render(form({ use_in: 'chat', always_in_emails: true }))
    expect(chat).toMatch(/<input type="checkbox" role="switch"[^>]*disabled=""/)
    expect(chat).not.toMatch(/<input type="checkbox" role="switch"[^>]*checked=""/)
    expect(chat).toContain('Not for an answer used in the website chat only.')
    const email = render(form({ use_in: 'email', always_in_emails: true }))
    expect(email).toMatch(/<input type="checkbox" role="switch"[^>]*checked=""/)
    expect(email).toContain('Five answers at most.')
  })

  it('says so under the days when the last is before the first', () => {
    const html = render(form({ valid_from: '2026-12-10', valid_until: '2026-12-01' }))
    expect(html).toContain('value="2026-12-10"')
    expect(html).toContain('The last day cannot be before the first.')
    expect(html).toContain('aria-invalid="true"')
  })
})

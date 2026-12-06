import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CrmContext } from '../CrmProvider'
import type { Bootstrap, BotGap } from '../lib/types'
import { AssistantPage } from './AssistantPage'
import { BEHAVIOUR_KEY, GAPS_KEY, KNOWLEDGE_KEY, MODEL_KEY } from './queries'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {}, resolveImage: (url: string | null | undefined) => url ?? null }))

const boot: Bootstrap = {
  name: 'HexaTech CRM',
  organization: { id: 7, name: 'Hotel Riga', industry: 'hotel' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-11-07', currency: 'EUR' },
  features: { chatbot: true, engagement: true, ai_capture: true },
  ai: { status: 'under', percent: 10 },
  staff: { id: 1, name: 'Maria', role: 'manager', can: { manage_bot: true, manage_widget: true, manage_pipelines: true, manage_canned: true, manage_team: true, delete_records: true } },
  widget: { key: 'k', active: true },
  counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 },
  setup: { done: 2, total: 6, complete: false },
}

const gap: BotGap = { message_id: 9, conversation_id: 3, visitor: 'Ada', question: 'Do you take dogs?', answer: 'No.', comment: null, rated_by: 'Peter', rated_at: '2026-11-06T10:00:00+00:00', ratings: 2, teachable: true }

function render(at: string, data: Partial<Bootstrap> = {}, seed: (qc: QueryClient) => void = () => {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  seed(client)
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <CrmContext.Provider value={{ data: { ...boot, ...data }, isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <AssistantPage />
        </CrmContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const behaviour = { id: 1, assistant_name: 'Ava', identity: null, goal: null, sales_style: 'consultative', tone: 'friendly', reply_length: 'moderate', language: 'en', core_rules: ['Never promise a price'], escalation_policy: null, fallback_message: null, custom_instructions: null, is_active: true }

describe('AssistantPage', () => {
  it('shows everything the AI knows and writes as sections with their state, the answers to fix counted', () => {
    const html = render('/crm/assistant', {}, qc => qc.setQueryData(GAPS_KEY, [gap]))
    for (const label of ['Business profile', 'Knowledge', 'Chat replies', 'Email replies', 'Answers to fix', 'Try it']) expect(html).toContain(label)
    // The AI's spend is for those who manage integrations, as it was on Integrations.
    expect(html.match(/role="tab"/g)).toHaveLength(6)
    expect(html).not.toContain('id="assistant-section-usage"')
    expect(html).toContain('To fix: 1')
    expect(html).toMatch(/>1<\/span><\/button>/)
    expect(html).toContain('title="Answers your team rated wrong in the inbox."')
    // It opens on the business profile, which the chat and the email writer both read.
    expect(html).toContain('id="assistant-section-business"')
    expect(html).toContain('aria-labelledby="assistant-section-business"')
    expect(html).toContain('role="tabpanel"')
    // Pop-ups are the website chat's now.
    expect(html).not.toContain('Pop-ups')
    const manager = render('/crm/assistant', { staff: { ...boot.staff, can: { ...boot.staff.can, manage_integrations: true } } })
    expect(manager.match(/role="tab"/g)).toHaveLength(7)
    expect(manager).toContain('id="assistant-section-usage"')
  })

  it('requires a specific brand for a multi-brand knowledge library and links to its business profile', () => {
    const brands = [
      { id: 1, name: 'Paper Studio', logo: null, color: null, is_default: true },
      { id: 2, name: 'Copper Studio', logo: null, color: null, is_default: false },
    ]
    const all = render('/crm/assistant?tab=knowledge', { brands })
    expect(all).toContain('Paper Studio')
    expect(all).toContain('Copper Studio')
    expect(all).toContain('crm.wizard.choose_knowledge_brand')
    expect(all).not.toContain('id="assistant-knowledge-answers"')
    const copper = render('/crm/assistant?tab=knowledge', { brands, brand_id: 2 })
    expect(copper).toContain('href="/crm/assistant?tab=business&amp;for_brand=2"')
    expect(copper).toContain('id="assistant-knowledge-answers"')
  })

  it('splits the behaviour into parts in the address, says whether it answers, and shows no save bar before a change', () => {
    const html = render('/crm/assistant?tab=chat', {}, qc => qc.setQueryData(BEHAVIOUR_KEY, behaviour))
    for (const title of ['Basics', 'Who it is', 'How it talks', 'Rules', 'Hand over', 'AI model', 'More']) expect(html).toContain(title)
    expect(html).toContain('aria-labelledby="assistant-behaviour-basics"')
    expect(html).toContain('value="Ava"')
    expect(html).toContain('Answering visitors')
    expect(html).toContain('Try the assistant')
    expect(html).toContain('Next: Who it is')
    expect(html).not.toContain('Unsaved changes')
    const rules = render('/crm/assistant?tab=chat&part=rules', {}, qc => qc.setQueryData(BEHAVIOUR_KEY, behaviour))
    expect(rules).toContain('value="Never promise a price"')
    expect(rules).toContain('What it may promise')
  })

  it('offers the AI model choice, marks what the plan lacks and says when the saved model cannot answer', () => {
    const html = render('/crm/assistant?tab=chat&part=model', {}, qc => {
      qc.setQueryData(BEHAVIOUR_KEY, behaviour)
      qc.setQueryData(MODEL_KEY, { provider: 'openai', model_name: 'gpt-5.5', temperature: 0.7, max_tokens: 1024, allowed_models: ['gpt-5.6-luna'] })
    })
    expect(html).toContain('Provider')
    expect(html).toContain('GPT-5.6 Luna')
    expect(html).toMatch(/<option value="gpt-5.6-terra" disabled="">[^<]*not in your plan/)
    // The saved model stays chosen (it is the current one), and the page says it cannot answer with it.
    expect(html).toMatch(/<option value="gpt-5.5" selected="">/)
    expect(html).toContain('Your plan does not include gpt-5.5')
    expect(html).toContain('Fine-tuning')
    expect(html).toContain('aria-label="Check that the model answers"')
    const open = render('/crm/assistant?tab=chat&part=model', {}, qc => {
      qc.setQueryData(BEHAVIOUR_KEY, behaviour)
      qc.setQueryData(MODEL_KEY, { provider: 'anthropic', model_name: 'claude-haiku-5-5', allowed_models: null })
    })
    expect(open).not.toContain('not in your plan')
    expect(open).not.toContain('Your plan does not include')
  })

  it('opens the section ?tab= names: the knowledge in three parts, its answers with a toolbar, its categories and documents', () => {
    const seed = (qc: QueryClient) => {
      qc.setQueryData([...KNOWLEDGE_KEY, 'items'], [{ id: 1, question: 'Is there parking?', answer: 'Yes, 20 € a night.', category_id: 2, category: { id: 2, name: 'Getting here' }, keywords: ['car'], priority: 0, use_count: 3, is_active: true }])
      qc.setQueryData([...KNOWLEDGE_KEY, 'categories'], [{ id: 2, name: 'Getting here', description: null, priority: 0, sort_order: 0, is_active: true, items_count: 1 }])
      qc.setQueryData([...KNOWLEDGE_KEY, 'documents'], [])
    }
    const html = render('/crm/assistant?tab=knowledge', {}, seed)
    for (const part of ['Answers', 'Categories', 'Documents']) expect(html).toContain(part)
    expect(html).toContain('Is there parking?')
    expect(html).toContain('Used 3 times')
    expect(html).toContain('Draft from a text')
    expect(html).toContain('Search questions and answers')
    expect(html).toContain('All categories')
    expect(html).toContain('aria-selected="true"')
    const categories = render('/crm/assistant?tab=knowledge&part=categories', {}, seed)
    expect(categories).toContain('Show the answers in Getting here')
    expect(categories).toContain('1 answers')
    const documents = render('/crm/assistant?tab=knowledge&part=documents', {}, seed)
    expect(documents).toContain('PDF, Word (.docx) or text (.txt), up to 10 MB.')
    expect(documents).toContain('accept=".pdf,.docx,.txt"')
    expect(documents).not.toContain('.doc,')

    // A document is what holds today or background only, and a manager says which.
    const two = render('/crm/assistant?tab=knowledge&part=documents', {}, qc => {
      seed(qc)
      qc.setQueryData([...KNOWLEDGE_KEY, 'documents'], [
        { id: 7, file_name: 'Company history.docx', mime_type: null, size_bytes: 2000, extracted_text: 'In 2023…', chunks_count: 1, processing_status: 'completed', reference_only: true, created_at: null },
        { id: 8, file_name: 'Price list.pdf', mime_type: null, size_bytes: 2000, extracted_text: 'Prices…', chunks_count: 1, processing_status: 'completed', reference_only: false, created_at: null },
      ])
    })
    expect(two.match(/Background only</g)).toHaveLength(1)
    expect(two).toContain('Use Company history.docx as current facts')
    expect(two).toContain('Mark Price list.pdf as background only (history and marketing)')
  })

  it('lists an answer to fix with its question and lets a manager teach it', () => {
    const html = render('/crm/assistant?tab=teach', {}, qc => qc.setQueryData(GAPS_KEY, [gap]))
    expect(html).toContain('Do you take dogs?')
    expect(html).toContain('Rated wrong by 2 people')
    expect(html).toContain('href="/crm/inbox?c=3"')
    expect(html).toContain('Teach the assistant')
    expect(html).toContain('1 to fix')
  })

  it('fills a manager\'s answer with a staff member\'s suggestion and says who suggested it', () => {
    const html = render('/crm/assistant?tab=teach', {}, qc => qc.setQueryData(GAPS_KEY, [{ ...gap, suggested_answer: 'Yes, dogs stay for 15 € a night.', suggested_by: 'Peter' }]))
    expect(html).toContain('Suggested by Peter')
    expect(html).toMatch(/<textarea[^>]*>Yes, dogs stay for 15 € a night\.<\/textarea>/)
    expect(html).toContain('Filled in with the suggestion')
  })

  it('shows staff the answers to fix: a manager writes the answer, they may suggest one and open the chat', () => {
    const can = { ...boot.staff.can, manage_bot: false }
    const html = render('/crm/assistant?tab=teach', { staff: { ...boot.staff, role: 'staff', can } }, qc => qc.setQueryData(GAPS_KEY, [{ ...gap, suggested_answer: 'Yes.', suggested_by: 'Peter' }]))
    expect(html).toContain('Do you take dogs?')
    expect(html).toContain('A manager writes the right answer')
    expect(html).toContain('href="/crm/inbox?c=3"')
    expect(html).toContain('Suggest the right answer')
    expect(html).toContain('Send the suggestion')
    expect(html).not.toContain('Teach the assistant')
    // Staff do not get a manager's prefilled form: the suggestion shows, their own box starts empty.
    expect(html).toMatch(/<textarea[^>]*><\/textarea>/)
  })

  it('draws the test chat with the assistant\'s name, starter questions and a message box', () => {
    const html = render('/crm/assistant?tab=try', {}, qc => qc.setQueryData(BEHAVIOUR_KEY, behaviour))
    expect(html).toContain('Ava')
    expect(html).toContain('What are your opening hours?')
    expect(html).toContain('Write as a visitor would…')
    expect(html).toContain('Behind the answer')
    expect(html).not.toContain('Try the assistant')
  })

  it('tells staff that trying the assistant is a manager\'s', () => {
    const can = { ...boot.staff.can, manage_bot: false }
    expect(render('/crm/assistant?tab=try', { staff: { ...boot.staff, role: 'staff', can } })).toContain('Only an owner or a manager can try the assistant here')
  })

  it('says the plan lacks the chatbot instead of showing the sections', () => {
    const html = render('/crm/assistant?tab=knowledge', { features: { chatbot: false, engagement: true, ai_capture: true } })
    expect(html).toContain('Your plan does not include this')
    expect(html).not.toContain('id="assistant-knowledge-answers"')
    // The chat's sections say so; the business profile and the email writer are not the chatbot's.
    expect(html.match(/Not in your plan/g)).toHaveLength(4)
    expect(render('/crm/assistant?tab=email', { features: { chatbot: false, engagement: true, ai_capture: true } })).not.toContain('Your plan does not include this')
  })
})

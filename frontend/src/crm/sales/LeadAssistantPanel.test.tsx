import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { assistantKey, useAssistant, type Assistant, type Coverage, type Result } from './assistantData'
import { LeadAssistantPanel } from './LeadAssistantPanel'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: { subject?: string; files?: string }) => args?.subject ?? (args?.files ? `${key} ${args.files}` : key),
    i18n: { language: 'en' },
  }),
}))

const original: Coverage = {
  customer_fields: 1, business_fields: 1, activities: 0, chats: 0, emails: 1, whatsapp: 0,
  email_state: 'captured', strategies: [], reply_to: { channel: 'email', subject: 'Prototype timing' },
}

function render(coverage: Coverage, decision: 'draft' | 'internal_action' = 'draft', plan: Partial<Result> = {}, state: Partial<Assistant> = {}) {
  const client = new QueryClient()
  client.setQueryData<Assistant>(assistantKey(41), {
    ...state, brand: { id: 1, name: 'Studio' }, revision: 1, strategies: {}, run: null,
    results: { reply: { id: 'reply', generated_at: '2026-11-24T10:00:00Z', subject: 'Proof', body: 'Friday works.',
      review_notes: ['Verify the finish internally.', 'Check the date.', 'Confirm the sample.', 'Fourth note.'], new_correspondence: true, decision, reason: 'Engineering owes an answer.', coverage, ...plan } },
  })
  function Panel() {
    return <LeadAssistantPanel leadId={41} recipient="buyer@example.org" mode="reply" query={useAssistant(41)}
      onMode={() => {}} onUse={() => {}} />
  }
  return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><Panel /></MemoryRouter></QueryClientProvider>)
}

describe('lead AI tools', () => {
  it('offers an editable draft for a timing recommendation only and keeps the warning outside the email', () => {
    const waiting = render(original, 'draft', { decision: 'wait', can_prepare: true, reason: 'Too early.' })
    expect(waiting).toContain('Too early.')
    expect(waiting).toContain('crm.sales.email.prepare')
    expect(waiting).toContain('crm.sales.email.recheck')
    expect(waiting).not.toContain('mailto:')
    for (const decision of ['internal_action', 'stop', 'wait'] as const) {
      expect(render(original, 'draft', { decision, can_prepare: false })).not.toContain('crm.sales.email.prepare')
    }
    const html = render(original, 'draft', { timing_advice: 'Too early.' })
    expect(html).toContain('Too early.')
    expect(html).toContain('crm.sales.email.body')
    expect(html.match(/href="mailto:[^"]+"/)?.[0]).not.toContain('early')
  })

  it('opens previously generated drafts and keeps verification notes out of the email', () => {
    const html = render(original)
    expect(html).toContain('Verify the finish internally.')
    expect(html).toContain('crm.sales.email.new_correspondence')
    expect(html).not.toContain('Fourth note.')
    expect(html.indexOf('crm.sales.email.body')).toBeLessThan(html.indexOf('crm.sales.email.recommendations'))
    for (const action of ['comment', 'revise', 'fresh']) expect(html).toContain(`inquiryDetail.proposal.${action}`)
    expect(html.match(/href="mailto:[^"]+"/)?.[0]).toBe('href="mailto:buyer@example.org?subject=Proof&amp;body=Friday%20works."')
    expect(html).not.toContain('crm.sales.context.history_limited')
  })

  it('shows the internal next action and removes compose and copy actions for a held email', () => {
    const html = render(original, 'internal_action')
    expect(html).toContain('Engineering owes an answer.')
    expect(html).toContain('crm.sales.email.internal_action')
    expect(html).not.toContain('href="mailto:')
    expect(html).not.toContain('crm.sales.email.use_activity')
    expect(html).not.toContain('Friday works.')
    expect(html).not.toContain('inquiryDetail.proposal.revise')
  })

  it('leaves the business profile, sources and conversation assessment off the tools panel', () => {
    const plan = { intent: 'Request a quote', next_step: 'Review the artwork', unanswered: ['Which finish?'] }
    for (const decision of ['draft', 'internal_action'] as const) {
      const html = render({ ...original, style_fields: 0 }, decision, plan)
      for (const key of ['profile.title', 'context.title', 'email.assessment']) expect(html).not.toContain('crm.sales.' + key)
      expect(html).not.toContain('/crm/assistant?tab=business')
    }
  })

  it('puts the three email actions first and keeps manual conversation context off both draft and setup screens', () => {
    for (const decision of ['draft', 'internal_action'] as const) {
      const html = render(original, decision, { source_message: 'Earlier pasted exchange.' })
      for (const key of ['reply', 'proposal', 'follow_up']) expect(html).toContain('crm.sales.compose.' + key)
      expect(html).toContain('aria-label="crm.sales.more_tools"')
      expect(html).not.toContain('crm.sales.source_message')
      expect(html).not.toContain('Earlier pasted exchange.')
      expect(html).not.toContain('crm.sales.describe.')
      expect(html).not.toContain('crm.sales.examples.')
    }
  })

  it('lets a manager have a comment remembered, and shows what a draft taught with a way back', () => {
    const learned = { id: 7, text: 'Lead with the price and the production time.' }
    // Teaching the writer is a manager's: staff are not offered the choice.
    expect(render(original)).not.toContain('crm.sales.lessons.remember')
    const manager = render(original, 'draft', { learned }, { can_review: true })
    expect(manager).toMatch(/<input type="checkbox"[^>]*checked=""/)
    expect(manager).toContain('crm.sales.lessons.remember')
    expect(manager).toContain('crm.sales.lessons.learned')
    expect(manager).toContain(learned.text)
    expect(manager).toContain('crm.sales.lessons.undo')
    expect(manager).toContain('/crm/assistant?tab=email&amp;part=lessons&amp;for_brand=1')
    // Everyone sees what the writer was taught; taking it back is a manager's.
    const staff = render(original, 'draft', { learned })
    expect(staff).toContain(learned.text)
    expect(staff).not.toContain('crm.sales.lessons.undo')
  })

  it('offers only quantity, total price and currency when approving a quote', () => {
    const html = render(original, 'draft', {}, { can_review: true, quote_currencies: ['EUR', 'GBP'] })
    for (const field of ['quantity', 'total', 'currency']) expect(html).toContain('crm.sales.quote.' + field)
    for (const field of ['scope', 'unit_price', 'reference', 'charges', 'tax_basis', 'valid_until']) expect(html).not.toContain('crm.sales.quote.' + field)
    expect(html).toContain('<option value="GBP">GBP</option>')
  })
})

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
      onMode={() => {}} onEmails={() => {}} onUse={() => {}} />
  }
  return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><Panel /></MemoryRouter></QueryClientProvider>)
}

describe('response email sources', () => {
  it('opens previously generated drafts and keeps verification notes out of the email', () => {
    const html = render(original)
    expect(html).toContain('Prototype timing')
    expect(html).toContain('Verify the finish internally.')
    expect(html).toContain('crm.sales.email.new_correspondence')
    expect(html).not.toContain('Fourth note.')
    expect(html.indexOf('crm.sales.email.body')).toBeLessThan(html.indexOf('crm.sales.email.recommendations'))
    expect(html).toMatch(/<details[^>]*><summary[^>]*>crm.sales.context.title<\/summary>/)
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

  it('keeps what a draft had to leave open in sight, and says when the company saved no style of its own', () => {
    const plan = { intent: 'Needs the delivery time.', next_step: 'Ask for the artwork.', unanswered: ['Transit time to Riga'] }
    const html = render({ ...original, style_fields: 0 }, 'draft', plan)
    expect(html).toMatch(/<details[^>]* open=""[^>]*><summary[^>]*>crm.sales.email.assessment<\/summary>/)
    for (const word of ['Needs the delivery time.', 'Ask for the artwork.', 'Transit time to Riga', 'crm.sales.email.unanswered_hint',
      'crm.sales.email.no_style', 'crm.sales.context.style_fields']) expect(html).toContain(word)

    // Everything answered and a style saved: the assessment stays folded and nothing is said about style.
    const settled = render({ ...original, style_fields: 2 }, 'draft', { ...plan, unanswered: [] })
    expect(settled).toMatch(/<details[^>]*><summary[^>]*>crm.sales.email.assessment<\/summary>/)
    expect(settled).not.toMatch(/<details[^>]* open=""[^>]*><summary[^>]*>crm.sales.email.assessment/)
    for (const word of ['crm.sales.email.unanswered_hint', 'crm.sales.email.no_style']) expect(settled).not.toContain(word)

    // A draft made before the style count was recorded says nothing either, and a held email offers no revision.
    expect(render(original)).not.toContain('crm.sales.email.no_style')
    const held = render({ ...original, style_fields: 0 }, 'internal_action', plan)
    for (const word of ['crm.sales.email.unanswered_hint', 'crm.sales.email.no_style']) expect(held).not.toContain(word)
  })

  it('keeps pasted correspondence editable alongside the instructions on a saved draft', () => {
    const html = render(original, 'draft', { source_message: 'Buyer on WhatsApp: about 40 badges each month.' })
    expect(html).toContain('crm.sales.source_message')
    expect(html).toContain('about 40 badges each month.')
    expect(html).toMatch(/maxLength="6000"/i)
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
    expect(manager).toContain('/crm/assistant?tab=business&amp;for_brand=1')
    // Everyone sees what the writer was taught; taking it back is a manager's.
    const staff = render(original, 'draft', { learned })
    expect(staff).toContain(learned.text)
    expect(staff).not.toContain('crm.sales.lessons.undo')
  })

  it('says which currency the draft was written in and what settled it', () => {
    const settled = render({ ...original, currency: 'GBP', currency_basis: 'customer_country' })
    expect(settled).toContain('crm.sales.context.currency')
    expect(settled).not.toContain('crm.sales.context.currency_unknown')
    expect(render({ ...original, currency: null, currency_basis: 'not_established' })).toContain('crm.sales.context.currency_unknown')
    // A draft made before the currency was settled says nothing about it.
    expect(render(original)).not.toContain('crm.sales.context.currency')
  })

  it('says which model wrote the draft and how hard it thought', () => {
    // The panel's `t` answers the key: the line and the effort's own word are both asked for.
    expect(render({ ...original, model: 'gpt-6.2-astra', effort: 'xhigh' })).toContain('crm.sales.context.written_by_effort')
    // An effort this screen has no word for is left unsaid; the model is still named.
    const unnamed = render({ ...original, model: 'gpt-6.2-sol', effort: 'max' })
    expect(unnamed).toContain('crm.sales.context.written_by')
    expect(unnamed).not.toContain('crm.sales.context.written_by_effort')
    // A draft made before this was recorded, a brief and a strategy say nothing.
    expect(render(original)).not.toContain('crm.sales.context.written_by')
  })

  it('names the files that came with the customer\'s unanswered emails, and says nothing when there were none', () => {
    const html = render({ ...original, attachments: ['Drawing rev B.pdf', 'logo <final>.png'] })
    // The names are the server's, shown as text beside the other sources.
    expect(html).toContain('crm.sales.context.attachments Drawing rev B.pdf, logo &lt;final&gt;.png')
    expect(render(original)).not.toContain('crm.sales.context.attachments')
    expect(render({ ...original, attachments: [] })).not.toContain('crm.sales.context.attachments')
  })

  it('identifies a WhatsApp request, writing samples and incomplete history', () => {
    const html = render({ ...original, emails: 0, whatsapp: 75, email_state: 'empty', reply_to: { channel: 'whatsapp' },
      writing_samples: 3, history_limited: true, discovery_fields: 1, knowledge_answers: 12, knowledge_documents: 0 })
    for (const word of ['crm.whatsapp.title', 'crm.sales.context.writing_samples', 'crm.sales.context.history_limited', 'crm.sales.context.discovery_fields']) {
      expect(html).toContain(word)
    }
    expect(html).toContain('crm.sales.context.knowledge_answers')
    expect(html).toContain('crm.sales.context.knowledge_documents')
    expect(html).not.toContain('crm.sales.email.reply_missing')
  })
})

import { describe, expect, it } from 'vitest'
import { controlsPayload, itemForm, itemProblems } from '../assistant/knowledge'
import { learningError, reviewPayload, running, type Suggestion } from './emailLearning'
import { changes, type EmailSettings } from './emailSettingsLogic'

const rule: Suggestion = { id: 'a', scope: 'reply', text: 'Start with the decision.', evidence: { sent: 4, replied: 2, rate: 50 } }

describe('email learning review', () => {
  it('only polls while the current scan is in progress', () => {
    expect(running(null)).toBe(false)
    for (const status of ['queued', 'running', 'failed'] as const) {
      expect(running({ id: 'r', started_at: '', status })).toBe(status !== 'failed')
    }
  })

  it('names the specific brand, run and suggestion, keeping evidence and scope server-side', () => {
    expect(reviewPayload(7, 'r', rule, 'approve', '  Revised rule  ')).toEqual({
      review_brand: 7, run: 'r', suggestion: 'a', action: 'approve', text: 'Revised rule',
    })
    expect(reviewPayload(7, 'r', rule, 'dismiss', 'discarded')).not.toHaveProperty('text')
    expect(learningError({ response: { status: 422, data: { error: 'lesson_known' } } })).toBe('crm.sales.lessons.errors.known')
    expect(learningError('review_changed')).toBe('crm.learning.errors.review_changed')
  })

  it('a knowledge question opens an email-only form, never a lesson or an answer', () => {
    const item = { ...rule, scope: 'knowledge' as const, text: 'Which files are supported?' }
    expect(() => reviewPayload(7, 'r', item, 'approve')).toThrow()
    const form = itemForm(null, item.text)
    expect(form.question).toBe(item.text)
    expect(controlsPayload(form)).toMatchObject({ use_in: 'email', always_in_emails: false })
    expect(itemProblems(form)).toContain('answer_required')
    expect(itemForm().use_in).toBe('all')
  })

  it('changes and resets only the selected kinds of message', () => {
    const saved: EmailSettings = {
      model: 'writer', effort: 'high', speed: 'fast', length: 'brief', formality: 'neutral', greeting: 'as_customer', language: 'customer',
      price_policy: 'manager_only', follow_up_after_days: 4, open_points_named: 2, closing_line: '', always_mention: '', never_say: [],
      reply_style: 'auto', proposal_style: 'summary', follow_up_style: 'helpful',
    }
    expect(changes({ ...saved, reply_style: 'direct', follow_up_style: 'auto' }, saved)).toEqual({ reply_style: 'direct', follow_up_style: 'auto' })
  })
})

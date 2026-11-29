import type { ThanksAnswer } from '../lib/types'

/**
 * Thanks' decisions (2026-11-29), pure because the page tests render to a string. Who may thank whom, how often and
 * what is kept are the server's (App\\Services\\Time\\Thanks); these only say what the card and the form show of its
 * answer and what a form sends.
 */

/** The reasons the bundles have words for (the server's Thanks::REASONS; a newer one is shown by its own name). */
export const REASONS = ['help', 'quality', 'speed', 'idea', 'teamwork'] as const
export type Reason = (typeof REASONS)[number]

export function isReason(code: string): code is Reason {
  return (REASONS as readonly string[]).includes(code)
}

/** The reasons to offer: the server's own list, in its order. */
export function reasonsOf(answer: Pick<ThanksAnswer, 'reasons'> | undefined): string[] {
  return answer?.reasons ?? []
}

/** The colleagues that can still be thanked today (the others were thanked already). */
export function thankable(answer: Pick<ThanksAnswer, 'people'> | undefined): NonNullable<ThanksAnswer['people']> {
  return (answer?.people ?? []).filter(person => !person.thanked)
}

/** Why "Say thanks" is not offered now, or null when it is. */
export type NoThanks = 'limit' | 'everyone' | 'nobody'

export function noThanks(answer: ThanksAnswer | undefined): NoThanks | null {
  if (!answer || (answer.people ?? []).length === 0) return 'nobody'
  if ((answer.left ?? 0) <= 0) return 'limit'
  return thankable(answer).length === 0 ? 'everyone' : null
}

export interface ThanksForm { to: number | null; reason: string; note: string }

export const EMPTY_FORM: ThanksForm = { to: null, reason: '', note: '' }

/** Whether the form can be sent: a colleague who can be thanked, a reason there is, a note that fits. */
export function canSend(form: ThanksForm, answer: ThanksAnswer | undefined): boolean {
  return form.to !== null && thankable(answer).some(person => person.user_id === form.to)
    && reasonsOf(answer).includes(form.reason) && form.note.trim().length <= (answer?.note_max ?? 200)
}

/** What `POST time/thanks` takes: the note only when something was written. */
export function sayBody(form: ThanksForm): { to: number; reason: string; note?: string } {
  const note = form.note.trim().replace(/\s+/g, ' ')
  return { to: form.to ?? 0, reason: form.reason, ...(note === '' ? {} : { note }) }
}

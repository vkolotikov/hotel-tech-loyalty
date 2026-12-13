import { failureOf } from '../lib/api'

/**
 * What the email writer was taught (the server's EmailLessons): a manager's comment on a draft, remembered when
 * they ask and handed to every later draft of the brand. The rules of what may be a lesson are the server's; the
 * screens only decide what to send and which sentence to show.
 */
export type Lesson = {
  id: number
  text: string
  source: 'comment' | 'manual' | 'mailbox'
  applies_to?: 'all' | 'proposal' | 'reply' | 'follow_up'
  is_active: boolean
  inquiry_id: number | null
  created_at: string | null
}

export type Lessons = {
  brand: { id: number; name: string }
  limit: number
  length: number
  lessons: Lesson[]
}

/** The device's last choice for "Remember this for future emails". */
export const LEARN_KEY = 'crm:email-learn'

/** The device's own note of a choice; a private window keeps it for the visit only. */
export function stored(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}

export function keep(key: string, value: string): void {
  try { window.localStorage.setItem(key, value) } catch { /* the choice lasts this visit */ }
}

/** A manager's comment is remembered unless they switched that off on this device. */
export function learnChoice(stored: string | null): boolean {
  return stored !== 'off'
}

/** What a generation sends beside the comment: only a manager teaches, and only a comment can. */
export function learnFlag(canTeach: boolean, comment: string, on: boolean): { learn?: true } {
  return canTeach && on && comment.trim() !== '' ? { learn: true } : {}
}

/** Why the add form cannot be sent yet, or null. The server checks the rest (money, terms, addresses, repeats). */
export function addRefusal(text: string, list: Pick<Lessons, 'limit' | 'length' | 'lessons'>): 'short' | 'long' | 'full' | null {
  const length = text.trim().length
  if (list.lessons.length >= list.limit) return 'full'
  if (length < 12) return 'short'
  return length > list.length ? 'long' : null
}

/** The server's refusals of a lesson (`lesson_<reason>`), each with its own sentence. */
export const LESSON_ERRORS = ['short', 'long', 'money', 'terms', 'contact', 'full', 'known'] as const

/** The i18n key for a refused lesson, or null when the failure is not about the lesson itself. */
export function lessonErrorKey(error: unknown): string | null {
  const reason = failureOf(error).code.replace(/^lesson_/, '')
  return (LESSON_ERRORS as readonly string[]).includes(reason) && failureOf(error).code.startsWith('lesson_') ? `crm.sales.lessons.errors.${reason}` : null
}

/** How many lessons are in use, for the card's count. */
export function inUse(list: Pick<Lessons, 'lessons'>): number {
  return list.lessons.filter(lesson => lesson.is_active).length
}

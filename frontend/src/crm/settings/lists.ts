/** Settings' sections and the small list helpers its editors share. Pure: the tests render to a string. */

/**
 * The sections, as `?tab=` names them (Get started links to `pipelines`). Owner 2026-12-06 ("settings where AI widget
 * mix with crm settings"): Settings is how the CRM itself works — the pipelines, the venue's own fields, the inbox's
 * canned replies, the email templates and the account. The business profile and the email assistant went to the AI
 * assistant's page, the mailbox and the lead forms to Integrations (shell/setupMoves.ts keeps the old addresses).
 */
export const SETTINGS_TABS = ['pipelines', 'fields', 'canned', 'templates', 'account'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

/** The places of a brand's business and email set-up, which a link from elsewhere names (round 6's four parts). */
export const BUSINESS_PARTS = ['profile', 'email', 'lessons', 'mailbox'] as const
export type BusinessPart = (typeof BUSINESS_PARTS)[number]

const BUSINESS_ADDRESS: Record<BusinessPart, string> = {
  profile: '/crm/assistant?tab=business',
  email: '/crm/assistant?tab=email',
  lessons: '/crm/assistant?tab=email&part=lessons',
  mailbox: '/crm/integrations?tab=mailbox',
}

/** The address of one of them, for a link from elsewhere (a lead's assistant, the knowledge page), for one brand. */
export function businessLink(part: BusinessPart = 'profile', brand?: number | null): string {
  return `${BUSINESS_ADDRESS[part]}${brand ? `&for_brand=${brand}` : ''}`
}

/**
 * The dot beside "Mailbox" on Integrations: green while the brand's email is read, amber while its connection is
 * switched off, grey with none. An organisation that may not use the mail service gets no dot (the part says why).
 */
export function mailboxMark(state: 'connected' | 'off' | 'none' | 'unavailable'): { tone: 'success' | 'pending' | 'neutral'; word: 'connected' | 'off' | 'none' } | null {
  if (state === 'unavailable') return null
  return { tone: state === 'connected' ? 'success' : state === 'off' ? 'pending' : 'neutral', word: state }
}

/** The section a `?tab=` names, or the first one when it names none of them. */
export function pickTab<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback
}

/** The address after a section was chosen: `?tab=` names it, or is left out for the first one; the rest is kept. */
export function withTab(prev: URLSearchParams, param: string, next: string, first: string): URLSearchParams {
  const out = new URLSearchParams(prev)
  if (next === first) out.delete(param)
  else out.set(param, next)
  return out
}

/** The list with item `index` moved one place up (-1) or down (+1); unchanged at either end. */
export function moveItem<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const target = index + dir
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list]
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export function removeAt<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index)
}

/** The ids of a list in its order after one item moved: the body a reorder endpoint takes. */
export function reorderIds<T extends { id: number }>(list: readonly T[], index: number, dir: -1 | 1): number[] {
  return moveItem(list, index, dir).map(item => item.id)
}

/** Whether the order moved anything at all (a move past either end does not). */
export function orderChanged<T extends { id: number }>(list: readonly T[], ids: readonly number[]): boolean {
  return list.some((item, i) => item.id !== ids[i])
}

/** Settings' sections and the small list helpers its editors share. Pure: the tests render to a string. */

/** The sections, as `?tab=` names them (Get started links to `pipelines`; round 5 adds the email templates). */
export const SETTINGS_TABS = ['canned', 'pipelines', 'forms', 'fields', 'templates', 'business', 'account'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

/**
 * The business section's parts, as `?part=` names them (round 6, owner 2026-12-05): the brand's profile first, then
 * how its customer emails are written, what the writer was taught, and the mailbox they are read from.
 */
export const BUSINESS_PARTS = ['profile', 'email', 'lessons', 'mailbox'] as const
export type BusinessPart = (typeof BUSINESS_PARTS)[number]

/** The address of one part of the business section, for a link from elsewhere (a lead's assistant, the knowledge page). */
export function businessLink(part: BusinessPart = 'profile', brand?: number | null): string {
  return `/crm/settings?tab=business${part === BUSINESS_PARTS[0] ? '' : `&part=${part}`}${brand ? `&for_brand=${brand}` : ''}`
}

/**
 * The dot beside "Mailbox" in the section's list: green while the brand's email is read, amber while its connection is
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

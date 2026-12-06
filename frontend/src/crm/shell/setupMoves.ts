/**
 * Set up, sorted by what it configures (owner 2026-12-06, "settings where AI widget mix with crm settings … better
 * logic"): everything the AI knows and writes is the AI assistant's page, everything a website visitor sees is the
 * website chat's, everything that connects the CRM to the outside is Integrations', and Settings keeps how the CRM itself
 * works. A section that moved keeps its old address working: `movedSetupAddress` names where an address that was
 * written before the move (a bookmark, a link in an email, an older page) now leads, or null for one that did not move.
 * Pure, tested; the rest of the address (`part`, `for_brand`, a section's own open item) comes along.
 */

interface Move {
  /** The page and section the address names now. */
  path: string
  tab: string | null
  /** The part the section opens on, when the old address named a section that is now one part of another. */
  part?: string | null
}

const SETTINGS_BUSINESS: Record<string, Move> = {
  profile: { path: '/crm/assistant', tab: 'business' },
  email: { path: '/crm/assistant', tab: 'email' },
  lessons: { path: '/crm/assistant', tab: 'email', part: 'lessons' },
  mailbox: { path: '/crm/integrations', tab: 'mailbox' },
}

function moveOf(pathname: string, tab: string | null, part: string | null): Move | null {
  const path = pathname.replace(/\/+$/, '')
  if (path === '/crm/settings') {
    if (tab === 'business') return SETTINGS_BUSINESS[part ?? 'profile'] ?? SETTINGS_BUSINESS.profile
    if (tab === 'forms') return { path: '/crm/integrations', tab: 'forms' }
  }
  if (path === '/crm/assistant') {
    if (tab === 'popups') return { path: '/crm/widget', tab: 'popups' }
    if (tab === 'behaviour') return { path: '/crm/assistant', tab: 'chat', part }
  }
  if (path === '/crm/widget' && tab === 'behaviour') return { path: '/crm/widget', tab: 'conversation', part }
  if (path === '/crm/integrations' && tab === 'ai') return { path: '/crm/assistant', tab: 'usage' }
  return null
}

export function movedSetupAddress(pathname: string, search: string): string | null {
  const params = new URLSearchParams(search)
  const move = moveOf(pathname, params.get('tab'), params.get('part'))
  if (!move) return null
  const out = new URLSearchParams(params)
  if (move.tab) out.set('tab', move.tab)
  else out.delete('tab')
  if (move.part) out.set('part', move.part)
  else out.delete('part')
  const query = out.toString()
  return `${move.path}${query ? `?${query}` : ''}`
}

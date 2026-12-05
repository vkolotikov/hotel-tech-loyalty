import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { CalendarDays } from 'lucide-react'
import '../i18n'
import { registerWorkspaceLocales } from './i18n'
import { WorkspaceShell } from './WorkspaceShell'
import { accentTokens } from './theme/accent'

registerWorkspaceLocales()

const auth = vi.hoisted(() => ({ user: null as null | { user_type: string; workspaces: Record<string, unknown> } }))
vi.mock('../stores/authStore', () => ({ useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth) }))
vi.mock('../lib/logout', () => ({ logoutAndRedirect: vi.fn() }))

afterEach(() => { auth.user = null })

const ahead = new Date(Date.now() + 5 * 86400000).toISOString()
const render = () => renderToStaticMarkup(
  <MemoryRouter initialEntries={['/loyalty']}>
    <WorkspaceShell workspace="loyalty" look={{ theme: 'light', rail: 'full', resolved: 'light', setTheme: () => {}, setRail: () => {} }}
      accent={accentTokens('#c9a84c', 'light')} initial="L" organization="Loyal Cafe" product="HexaTech Loyalty" person="Anna"
      nav={[{ to: '/loyalty', end: true, icon: CalendarDays, label: 'Overview' }]} fullAdmin={null}
      moduleLinks={[{ to: '/account/team', label: 'Team' }, { to: '/account/products', label: 'Plan & products' }]} header={<p>header</p>}>
      <main>page</main>
    </WorkspaceShell>
  </MemoryRouter>,
)

describe('the trial notice in every workspace\'s frame (owner 2026-12-04)', () => {
  it('says until when the free trial runs and leads to the packages, in the top bar and in the phone menu', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true, trial_end: ahead } } }
    const html = render()
    const notices = html.match(/<a[^>]*data-trial-notice=""[^>]*>[\s\S]*?<\/a>/g) ?? []
    expect(notices).toHaveLength(2)
    for (const notice of notices) {
      expect(notice).toContain('href="/account/products?subscribe=1"')
      // A day and a short month, in the language's own order ("Dec 9", "9. Dez.").
      expect(notice).toMatch(/Free trial until (?:[A-Z][a-z]{2} \d{1,2}|\d{1,2} [A-Z][a-z]{2})/)
      expect(notice).toContain('See packages')
    }
    // The top bar's is for 1024 px and wider (the menu's below it), and names both parts to a screen reader.
    expect(notices[0]).toMatch(/class="hidden [^"]*lg:inline-flex/)
    expect(notices[0]).toMatch(/aria-label="Free trial until [^"]+\. See packages"/)
  })

  it('says nothing once the trial is paid for or over (the server names no end), and nothing to a full customer', () => {
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true } } }
    expect(render()).not.toContain('data-trial-notice')
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: true, only: true, trial_end: new Date(Date.now() - 60000).toISOString() } } }
    expect(render()).not.toContain('data-trial-notice')
    auth.user = { user_type: 'staff', workspaces: { loyalty: { landing: false, trial_end: ahead } } }
    expect(render()).not.toContain('data-trial-notice')
    auth.user = null
    expect(render()).not.toContain('data-trial-notice')
  })
})

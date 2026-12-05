import { describe, expect, it } from 'vitest'
import { fullAdminLogin, landingPath, loginPath, loginPathAfterExpiry, moduleHome, moduleRedirect, openTrialEnd, planModules, showsWorkspaceLink, SUBSCRIBE_PAGE } from './landing'

const staff = (workspaces: Record<string, unknown> = {}) => ({ user_type: 'staff', workspaces })

describe('showsWorkspaceLink', () => {
  it('shows the way into a workspace to staff of an organisation that has it', () => {
    expect(showsWorkspaceLink(staff({ content: { landing: false } }), 'content')).toBe(true)
    expect(showsWorkspaceLink(staff({ appointments: { landing: false } }), 'appointments')).toBe(true)
    expect(showsWorkspaceLink(staff({ loyalty: { landing: false } }), 'loyalty')).toBe(true)
    expect(showsWorkspaceLink(staff({ content: { landing: false } }), 'loyalty')).toBe(false)
  })

  it('shows nothing to an organisation without it (the Appointments plan has no Content), to a member, or before sign-in', () => {
    expect(showsWorkspaceLink(staff({ appointments: { only: true } }), 'content')).toBe(false)
    expect(showsWorkspaceLink({ user_type: 'member', workspaces: { content: {} } }, 'content')).toBe(false)
    expect(showsWorkspaceLink(null, 'content')).toBe(false)
  })
})

describe('loginPathAfterExpiry', () => {
  it('brings a sign-in that ran out back to the same workspace page, on Loyalty\'s and Content\'s own sign-in pages', () => {
    expect(loginPathAfterExpiry('/content/posts', '?status=draft')).toBe('/content/login?redirect=%2Fcontent%2Fposts%3Fstatus%3Ddraft')
    expect(loginPathAfterExpiry('/content', '')).toBe('/content/login?redirect=%2Fcontent')
    expect(loginPathAfterExpiry('/appointments/clients', '')).toBe('/appointments/login?redirect=%2Fappointments%2Fclients')
    expect(loginPathAfterExpiry('/loyalty/members/7', '')).toBe('/loyalty/login?redirect=%2Floyalty%2Fmembers%2F7')
  })

  it('keeps the plain sign-in everywhere else, including addresses that only start alike', () => {
    expect(loginPathAfterExpiry('/leads', '?tab=customers')).toBe('/login')
    expect(loginPathAfterExpiry('/contentious', '')).toBe('/login')
    expect(loginPathAfterExpiry('/loyalty-presets', '')).toBe('/login')
  })
})

describe('landingPath', () => {
  it('lands on Content after sign-in when the organisation chose it and nothing else was asked for', () => {
    expect(landingPath(staff({ content: { landing: true } }), '/')).toBe('/content')
    expect(landingPath(staff({ content: { landing: true } }), '/leads')).toBe('/leads')
    expect(landingPath(staff({ content: { landing: false } }), '/')).toBe('/')
  })

  it('lands on Loyalty after sign-in when the organisation chose it (one landing per organisation, the server keeps it so)', () => {
    expect(landingPath(staff({ loyalty: { landing: true } }), '/')).toBe('/loyalty')
    expect(landingPath(staff({ loyalty: { landing: true } }), '/members')).toBe('/members')
    expect(landingPath(staff({ appointments: { only: true }, loyalty: { landing: true } }), '/')).toBe('/appointments')
  })

  it('keeps the Appointments rules: its landing, its plan, and members to their portal', () => {
    expect(landingPath(staff({ appointments: { landing: true } }), '/')).toBe('/appointments')
    expect(landingPath(staff({ appointments: { only: true } }), '/content')).toBe('/appointments')
    expect(landingPath({ user_type: 'member' }, '/content')).toBe('/portal')
  })
})

describe('modules bought on their own (owner 2026-11-02)', () => {
  const loyaltyOnly = staff({ loyalty: { landing: true, only: true } })
  const both = staff({ content: { landing: false, only: true }, loyalty: { landing: true, only: true } })

  it('names the workspaces the server marks only, in its order, and nothing for a full customer or a member', () => {
    expect(planModules(loyaltyOnly)).toEqual(['loyalty'])
    expect(planModules(both)).toEqual(['loyalty', 'content'])
    expect(planModules(staff({ appointments: { only: true }, content: { only: true } }))).toEqual(['appointments', 'content'])
    expect(planModules(staff({ appointments: { only: false }, loyalty: { landing: true } }))).toBeNull()
    expect(planModules({ user_type: 'member', workspaces: { loyalty: { only: true } } })).toBeNull()
    expect(planModules(null)).toBeNull()
  })

  it('lands on the workspace the server lands them on, else the first', () => {
    expect(moduleHome(loyaltyOnly)).toBe('/loyalty')
    expect(moduleHome(staff({ content: { landing: true, only: true }, loyalty: { landing: false, only: true } }))).toBe('/content')
    expect(moduleHome(staff({ content: { only: true } }))).toBe('/content')
    expect(moduleHome(staff({ loyalty: { landing: true } }))).toBeNull()
  })

  it('follows a link into a bought workspace or the account pages and sends anything else home', () => {
    expect(landingPath(loyaltyOnly, '/')).toBe('/loyalty')
    expect(landingPath(loyaltyOnly, '/members')).toBe('/loyalty')
    expect(landingPath(loyaltyOnly, '/content/posts')).toBe('/loyalty')
    expect(landingPath(loyaltyOnly, '/loyalty/members/7')).toBe('/loyalty/members/7')
    expect(landingPath(loyaltyOnly, '/loyaltyx')).toBe('/loyalty')
    expect(landingPath(loyaltyOnly, '/account/products?success=1')).toBe('/account/products?success=1')
    expect(landingPath(both, '/content/posts')).toBe('/content/posts')
  })
})

describe('HexaTech CRM, the fourth workspace (2026-11-07)', () => {
  const crmOnly = staff({ crm: { landing: true, only: true } })

  it('is a module in the server order, last, and lands its staff on /crm', () => {
    expect(planModules(crmOnly)).toEqual(['crm'])
    expect(planModules(staff({ crm: { only: true }, loyalty: { landing: true, only: true } }))).toEqual(['loyalty', 'crm'])
    expect(moduleHome(crmOnly)).toBe('/crm')
    expect(landingPath(crmOnly, '/engagement')).toBe('/crm')
    expect(landingPath(crmOnly, '/crm/inbox?c=4')).toBe('/crm/inbox?c=4')
    expect(landingPath(staff({ crm: { landing: true } }), '/')).toBe('/crm')
    // HexaTech Time Planner, sold on its own since 2026-11-09, comes after CRM and has its own sign-in page.
    expect(planModules(staff({ time: { only: true }, crm: { landing: true, only: true } }))).toEqual(['crm', 'time'])
    expect(landingPath(staff({ time: { landing: true } }), '/')).toBe('/time')
    expect(loginPath({ pathname: '/time/plan', search: '?view=week' })).toBe('/time/login?redirect=%2Ftime%2Fplan%3Fview%3Dweek')
    expect(showsWorkspaceLink(staff({ crm: { landing: false } }), 'crm')).toBe(true)
  })

  it('has its own sign-in page, and a sign-in that runs out comes back to the same page', () => {
    expect(loginPath({ pathname: '/crm/leads/3', search: '?tab=notes' })).toBe('/crm/login?redirect=%2Fcrm%2Fleads%2F3%3Ftab%3Dnotes')
    expect(loginPathAfterExpiry('/crm/inbox', '')).toBe('/crm/login?redirect=%2Fcrm%2Finbox')
    // The full admin's own CRM pages are not the workspace.
    expect(loginPathAfterExpiry('/crm-settings', '')).toBe('/login')
  })
})

describe('the Billing address for an organisation on modules (2026-12-04)', () => {
  const crmOnly = staff({ crm: { landing: true, only: true } })
  const both = staff({ content: { landing: false, only: true }, loyalty: { landing: true, only: true } })

  it('is Plan & products, where a tool is paid for; every other full-admin address is still the workspace', () => {
    expect(moduleRedirect(crmOnly, '/billing')).toBe('/account/products')
    expect(moduleRedirect(crmOnly, '/billing/')).toBe('/account/products')
    expect(moduleRedirect(both, '/billing')).toBe('/account/products')
    expect(moduleRedirect(crmOnly, '/leads')).toBe('/crm')
    expect(moduleRedirect(crmOnly, '/')).toBe('/crm')
    expect(moduleRedirect(crmOnly, '/billings')).toBe('/crm')
    expect(moduleRedirect(both, '/settings')).toBe('/loyalty')
  })

  it('sends nobody the full admin serves anywhere', () => {
    expect(moduleRedirect(staff({ crm: { landing: false } }), '/billing')).toBeNull()
    expect(moduleRedirect({ user_type: 'member' }, '/billing')).toBeNull()
    expect(moduleRedirect(null, '/billing')).toBeNull()
  })

  it('is come back to after signing in: the link in the trial reminder ends on the page that takes the payment', () => {
    expect(fullAdminLogin('/billing')).toBe('/login?redirect=%2Fbilling')
    expect(fullAdminLogin('/leads')).toBe('/login')
    expect(fullAdminLogin('/')).toBe('/login')
    expect(landingPath(crmOnly, '/billing')).toBe('/account/products')
    expect(landingPath(both, '/billing')).toBe('/account/products')
    expect(landingPath(crmOnly, '/leads')).toBe('/crm')
    // A full customer's Billing is the full admin's own page, as before.
    expect(landingPath(staff({ crm: { landing: false } }), '/billing')).toBe('/billing')
  })
})

describe('the free trial of an organisation on modules, said in every workspace (2026-12-04)', () => {
  const now = new Date('2026-12-04T12:00:00Z')
  const trial = (end: string) => staff({ loyalty: { landing: true, only: true, trial_end: end } })

  it('is the trial\'s end while it is still ahead', () => {
    expect(openTrialEnd(trial('2026-12-09T06:00:00+00:00'), now)).toBe('2026-12-09T06:00:00+00:00')
    // Any workspace of the plan carries it; the first that does is read.
    expect(openTrialEnd(staff({ content: { landing: false, only: true }, loyalty: { landing: true, only: true, trial_end: '2026-12-09T06:00:00+00:00' } }), now)).toBe('2026-12-09T06:00:00+00:00')
  })

  it('is nothing once the end has passed (the sign-in answer is kept for days), or when the server named none', () => {
    expect(openTrialEnd(trial('2026-12-04T11:59:00+00:00'), now)).toBeNull()
    expect(openTrialEnd(trial('2026-12-04T12:00:00+00:00'), now)).toBeNull()
    expect(openTrialEnd(trial('not a date'), now)).toBeNull()
    expect(openTrialEnd(staff({ loyalty: { landing: true, only: true } }), now)).toBeNull()
  })

  it('is nothing for a full customer, a member or nobody', () => {
    expect(openTrialEnd(staff({ loyalty: { landing: false, trial_end: '2026-12-09T06:00:00+00:00' } }), now)).toBeNull()
    expect(openTrialEnd({ user_type: 'member', workspaces: { loyalty: { only: true, trial_end: '2026-12-09T06:00:00+00:00' } } }, now)).toBeNull()
    expect(openTrialEnd(null, now)).toBeNull()
  })

  it('leads to Plan & products with the packages open, a page an organisation on modules may reach', () => {
    expect(SUBSCRIBE_PAGE).toBe('/account/products?subscribe=1')
    expect(landingPath(trial('2026-12-09T06:00:00+00:00'), SUBSCRIBE_PAGE)).toBe(SUBSCRIBE_PAGE)
  })
})

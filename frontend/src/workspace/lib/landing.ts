/**
 * Where people go between the full admin and its workspaces — HexaTech
 * Appointments (/appointments), HexaTech Content (/content), HexaTech
 * Loyalty (/loyalty) and HexaTech CRM (/crm, 2026-11-07): the generic
 * half of the way in (spec 2026-10-14 §6.1). The Appointments-only rules
 * (its plan, its pages in the full admin) stay in appointments/lib/landing.ts,
 * which re-exports these.
 */
export type WorkspaceName = 'appointments' | 'content' | 'loyalty' | 'crm' | 'time'

export interface LandingUser {
  user_type?: string
  loyalty_scan_only?: boolean
  // `trial_end`: on modules, the end of a free trial nobody has paid for yet (Organization::openTrialEnd, 2026-12-04).
  workspaces?: {
    appointments?: { landing?: boolean; has_services?: boolean; only?: boolean; trial_end?: string }
    content?: { landing?: boolean; only?: boolean; trial_end?: string }
    loyalty?: { landing?: boolean; only?: boolean; trial_end?: string }
    crm?: { landing?: boolean; only?: boolean; trial_end?: string }
    time?: { landing?: boolean; only?: boolean; trial_end?: string }
  }
}

/** A workspace page: /appointments…, /content…, /loyalty… or /crm… (not /contentious, not /crm-settings). */
const WORKSPACE_PAGE = /^\/(appointments|content|loyalty|crm|time)(\/|$)/

/** The server's order of the modules (App\Support\PlanModules): where staff land when nothing else says. */
const MODULE_ORDER: readonly WorkspaceName[] = ['appointments', 'loyalty', 'content', 'crm', 'time']

/** The account pages an organisation on modules keeps beside its workspaces (Plan & products, Team, connections). */
const ACCOUNT_PAGE = /^\/account\/(products|team|connections)(\/|\?|$)/

const pageOf = (name: WorkspaceName) => new RegExp(`^/${name}(/|\\?|$)`)

/**
 * The workspaces an organisation on modules bought (owner 2026-11-02: HexaTech Loyalty, Content or Appointments
 * on their own, one or several), in the server's order; null for a full customer, a member or before sign-in.
 * The server marks each of them `only` (Organization::workspacesPayload).
 */
export function planModules(user: LandingUser | null | undefined): WorkspaceName[] | null {
  if (!user || user.user_type === 'member') return null
  const held = MODULE_ORDER.filter(name => user.workspaces?.[name]?.only === true)
  return held.length > 0 ? held : null
}

/** Where staff of an organisation on modules belong: the workspace the server lands them on, else the first. Null for everyone else. */
export function moduleHome(user: LandingUser | null | undefined): string | null {
  const held = planModules(user)
  if (!held) return null
  return `/${held.find(name => user?.workspaces?.[name]?.landing === true) ?? held[0]}`
}

/**
 * The end of the free trial of an organisation on modules while it is still ahead and nothing is paid for: what every
 * workspace says at its top, with the way to the packages (owner 2026-12-04). The server leaves it out once a card is
 * saved; the clock here leaves it out once it has passed (the sign-in answer is kept for days). Null for everyone else.
 */
export function openTrialEnd(user: LandingUser | null | undefined, now: Date = new Date()): string | null {
  const end = (planModules(user) ?? []).map(name => user?.workspaces?.[name]?.trial_end).find(Boolean)
  if (!end) return null
  const at = new Date(end).getTime()
  return Number.isNaN(at) || at <= now.getTime() ? null : end
}

/** Where the trial notice leads: Plan & products with the packages open. */
export const SUBSCRIBE_PAGE = '/account/products?subscribe=1'

/** The full admin's Billing page. Billing's emails ("Choose a plan", "Manage billing") link to it for every customer. */
const BILLING_PAGE = /^\/billing(\/|\?|$)/

/**
 * Where a full-admin address sends staff of an organisation on modules (null for everyone the full admin serves):
 * Billing is their Plan & products — the page where they pay — and everything else their workspace. Before
 * 2026-12-04 the trial reminder's "Choose a plan" landed a tool's customer on the workspace's first screen.
 */
export function moduleRedirect(user: LandingUser | null | undefined, pathname: string): string | null {
  const home = moduleHome(user)
  if (!home) return null
  return BILLING_PAGE.test(pathname) ? '/account/products' : home
}

/** The sign-in a signed-out visit to a full-admin address goes to: Billing is come back to (an email's link), the rest is not. */
export function fullAdminLogin(pathname: string): string {
  return BILLING_PAGE.test(pathname) ? '/login?redirect=%2Fbilling' : '/login'
}

/**
 * Whether the full admin shows its way into a workspace (the menu item, the
 * hub tile, the buttons on its pages): staff of an organisation that has
 * the workspace. The menu's own rules still apply on top.
 */
export function showsWorkspaceLink(user: LandingUser | null | undefined, name: WorkspaceName): boolean {
  return user?.user_type !== 'member' && user?.workspaces?.[name] != null
}

/**
 * A `?redirect=` the sign-in screen may follow: a path on this site, or the
 * dashboard. `//host` and `/\host` are other sites to a browser.
 */
export function safeRedirect(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\') ? raw : '/'
}

/**
 * The sign-in screen, set to bring the visitor back to where they were (see safeRedirect). From HexaTech Appointments,
 * Loyalty, Content or CRM it is that product's own sign-in page (/appointments/login, /loyalty/login, /content/login,
 * /crm/login, /time/login; owner 2026-11-02, Appointments 2026-11-04, CRM 2026-11-07, Time Planner 2026-11-09): the same
 * accounts, the product's own look.
 */
export function loginPath(location: { pathname: string; search: string }): string {
  const product = /^\/(appointments|loyalty|content|crm|time)(\/|$)/.exec(location.pathname)?.[1]
  return `${product ? `/${product}` : ''}/login?redirect=${encodeURIComponent(location.pathname + location.search)}`
}

/**
 * Where a sign-in that ran out sends the user: back to the same workspace
 * page after signing in again (spec §8.2); every other page keeps the plain
 * sign-in it always had.
 */
export function loginPathAfterExpiry(pathname: string, search: string): string {
  return WORKSPACE_PAGE.test(pathname) ? loginPath({ pathname, search }) : '/login'
}

/**
 * Where a user goes right after signing in. `fallback` is what the sign-in
 * screen would have used anyway ('/' or an explicit ?redirect=): a workspace
 * is chosen only when nothing else was asked for and the organisation chose
 * it (`--landing`; one per organisation); everyone else lands where they
 * always did. On modules (the Appointments plan, Loyalty or Content bought
 * on their own) the workspaces bought are all there is: a link into one of
 * them or into the account pages is followed, anything else lands on its home.
 */
export function landingPath(user: LandingUser | null | undefined, fallback: string): string {
  if (user?.user_type === 'member') return '/portal'
  if (user?.loyalty_scan_only) return '/loyalty/partner'
  const held = planModules(user)
  if (held) return held.some(name => pageOf(name).test(fallback)) || ACCOUNT_PAGE.test(fallback) ? fallback : moduleRedirect(user, fallback)!
  if (fallback === '/' && user?.workspaces?.appointments?.landing === true) return '/appointments'
  if (fallback === '/' && user?.workspaces?.content?.landing === true) return '/content'
  if (fallback === '/' && user?.workspaces?.loyalty?.landing === true) return '/loyalty'
  if (fallback === '/' && user?.workspaces?.crm?.landing === true) return '/crm'
  if (fallback === '/' && user?.workspaces?.time?.landing === true) return '/time'
  return fallback
}

import type { CSSProperties, ReactNode } from 'react'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import {
  LayoutDashboard, Users, Gift, BarChart2, Sparkles,
  Bell, Settings, LogOut, Hotel, Scan, Bot, Inbox, Mail,
  Crown, Building2, FileText, Globe, Star,
  Briefcase, ClipboardList, Radio, ScrollText,
  ChevronLeft, ChevronRight, ChevronDown,
  BedDouble, CreditCard, Home, Package,
  UserCog, AlertTriangle, Scissors, CalendarDays,
  Menu, X, MoreHorizontal, Lock, Link2, PenLine, Award, MessagesSquare, CalendarClock,
  Tags, Receipt, Search, TicketPercent
} from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { GlobalSearch } from './GlobalSearch'
import UpgradeFeatureModal from './UpgradeFeatureModal'
import GraceWindowBanner from './GraceWindowBanner'
import { useBrandStore, type BrandSummary } from '../stores/brandStore'
import { api, resolveImage } from '../lib/api'
import { logoutAndRedirect } from '../lib/logout'
import { preloadRoute } from '../lib/routePreload'
import { useRealtimeEvents } from '../hooks/useRealtimeEvents'
import { useTaskReminders } from '../hooks/useTaskReminders'
import { useSubscription } from '../hooks/useSubscription'
// Pure predicate, no component imports — see the `_lapsed` map below for
// why the sidebar has to ask the same question `LandingPages.tsx` asks.
import { landingEntitled, landingNavTreatment } from '../pages/landing/landingAccess'
import { useSettings } from '../lib/crmSettings'
import { BrandSwitcher } from './BrandSwitcher'
// MemberQuickSearch removed 2026-05-20 — replaced by GlobalSearch which
// covers Members + Customers + Inquiries + Companies + Reservations.
// Keeping both mounted caused a real bug: both listened for Cmd+K, both
// opened simultaneously, and the GlobalSearch backdrop at z-50 was left
// behind the foreground MemberQuickSearch at z-[100]. After the user
// used the foreground modal, the backdrop covered the sidebar and ate
// every nav click until the modal was dismissed — looked like "stuck
// menu" to the user.
import { LangSwitcher } from './LangSwitcher'
import { useTranslation } from 'react-i18next'
import { useVocabulary } from '../lib/vocabulary'
import { useIndustryHiddenGroups, useIndustryHiddenItems } from '../lib/industryGating'
import { IndustryMismatchBanner } from './IndustryMismatchBanner'
import { showsWorkspaceLink, type WorkspaceName } from '../workspace/lib/landing'
import { GLASS_NAV_ACCENT_TEXT } from '../theme/glassTokens'
import { activeItemOf, isGroupOpen, menuMatches } from './navMenu'
import './navMenu.css'
import { VisibleMenuContext } from './visibleMenu'
import { LIGHT_NAV_ACCENT_TEXT } from '../theme/lightTokens'
import { NAV_ACCENT } from '../theme/navAccents'

// gate: 'all' = everyone, 'admin' = super_admin/manager only, or a staff permission key
export type NavGate = 'all' | 'admin' | 'can_manage_offers' | 'can_view_analytics'

interface NavItem {
  path: string
  /**
   * i18n key (e.g. `nav.items.dashboard`). Resolved with `t()` at
   * render time — see `getDisplayLabel()` further down. Keeping the
   * key in the structural list (rather than threading translated
   * strings through here) means the list stays language-agnostic and
   * fine to use from useMemo / route maps.
   */
  labelKey: string
  /** English fallback for places that don't have i18n in context. */
  defaultLabel: string
  icon: any
  gate: NavGate
  product?: string   // required SaaS product slug
  feature?: string   // required SaaS feature key
  altPaths?: string[] // sibling routes that should keep this item highlighted (used for PairTabs siblings)
  /** The way into a workspace beside the full admin: shown only where `showsWorkspaceLink()` says so. */
  workspace?: WorkspaceName
  /**
   * The group whose switches still decide this item after it moved (2026-11-09 menu): Settings → Sidebar Menu's
   * hidden groups, a staff member's allowed groups and the industry's hidden groups are asked about this group, as
   * they were before the item moved. Unset: the item's own group, as always.
   */
  home?: string
  /** An app tile's short name and colour in the Workspaces launcher. */
  shortKey?: string
  shortLabel?: string
  tint?: string
}

interface NavGroup {
  labelKey: string
  defaultLabel: string
  /** Per-group accent — drives the colored dot in the header + the
   *  tinted active-item background. Keeps groups visually distinct
   *  without making the sidebar look cartoony. */
  accent: string
  /** `apps`: drawn as a launcher of tiles (the Workspaces group) instead of a list. */
  layout?: 'apps'
  items: NavItem[]
}

// Exported so MenuSettings.tsx's own hand-authored TOGGLEABLE/LOCKED lists
// (Settings → Sidebar Menu) can be checked against this array in a test,
// rather than drifting silently the way "Landing pages" just did (Task 5
// fix round 1) — see MenuSettings.navGroupParity.test.ts.
export const navGroups: NavGroup[] = [
  {
    // The 2026-11-09 menu (owner: "better menu structure", then "put workspaces more on top"): the ways into the HexaTech
    // workspaces, which sat one per group further down, gathered in one launcher at the very top. Each keeps its gates and its `home` — the group
    // it used to sit in — so Sidebar Menu's hidden groups, a staff member's allowed groups and the industry still
    // decide it exactly as before; this group can also be hidden whole.
    labelKey: 'nav.groups.workspaces', defaultLabel: 'Workspaces',
    accent: NAV_ACCENT.teal, // teal
    layout: 'apps',
    items: [
      // The way into HexaTech Loyalty (spec 2026-10-21 §6.7): everyone who may open it; the hubs stay in Members & Loyalty.
      { path: '/loyalty',      labelKey: 'nav.items.loyalty_workspace',      defaultLabel: 'HexaTech Loyalty',      shortKey: 'nav.apps.loyalty',      shortLabel: 'Loyalty',      icon: Award,          gate: 'all', product: 'loyalty', workspace: 'loyalty',      home: 'Members & Loyalty', tint: NAV_ACCENT.amber },
      // The same service bookings in the calendar-first workspace (owner, 2026-10-11: the left panel is its only way in).
      { path: '/appointments', labelKey: 'nav.items.appointments_workspace', defaultLabel: 'HexaTech Appointments', shortKey: 'nav.apps.appointments', shortLabel: 'Appointments', icon: CalendarDays,   gate: 'all', product: 'booking', workspace: 'appointments', home: 'Bookings',          tint: NAV_ACCENT.emerald },
      // HexaTech CRM (2026-11-07: the AI chat widget, the inbox and the CRM in one workspace).
      { path: '/crm',          labelKey: 'nav.items.crm_workspace',          defaultLabel: 'HexaTech CRM',          shortKey: 'nav.apps.crm',          shortLabel: 'CRM',          icon: MessagesSquare, gate: 'all', workspace: 'crm',                         home: 'CRM & Marketing',   tint: NAV_ACCENT.pink },
      // HexaTech Content (spec 2026-10-14 §6.9).
      { path: '/content',      labelKey: 'nav.items.content_workspace',      defaultLabel: 'HexaTech Content',      shortKey: 'nav.apps.content',      shortLabel: 'Content',      icon: PenLine,        gate: 'all', workspace: 'content',                     home: 'CRM & Marketing',   tint: NAV_ACCENT.violet },
      // HexaTech Time Planner (2026-11-09): locked like the Planner itself on a plan without time_management.
      { path: '/time',         labelKey: 'nav.items.time_workspace',         defaultLabel: 'HexaTech Time Planner', shortKey: 'nav.apps.time',         shortLabel: 'Time Planner', icon: CalendarClock,  gate: 'all', feature: 'time_management', workspace: 'time', home: 'Operations',        tint: NAV_ACCENT.cyan },
    ],
  },
  {
    labelKey: 'nav.groups.overview', defaultLabel: 'Overview',
    accent: NAV_ACCENT.blue, // blue
    items: [
      { path: '/',          labelKey: 'nav.items.dashboard',    defaultLabel: 'Dashboard',   icon: LayoutDashboard, gate: 'all' },
      // Analytics is plain charts/KPIs (no LLM) so it gates only on the
      // staff `can_view_analytics` flag, not on the `ai_insights` plan
      // feature. Previously admins on a plan without the AI feature were
      // hidden from Analytics even though that page does no AI work.
      { path: '/analytics', labelKey: 'nav.items.analytics',    defaultLabel: 'Analytics',   icon: BarChart2,       gate: 'can_view_analytics' },
      // AI Insights does call the LLM (CrmAiService) — the ai_insights
      // feature flag stays here, so plans without AI don't see it.
      { path: '/ai',        labelKey: 'nav.items.ai_insights',  defaultLabel: 'AI Insights', icon: Sparkles,        gate: 'can_view_analytics', feature: 'ai_insights' },
    ],
  },
  {
    labelKey: 'nav.groups.ai_chat', defaultLabel: 'AI Chat',
    accent: NAV_ACCENT.violet, // violet
    items: [
      { path: '/engagement',     labelKey: 'nav.items.engagement',     defaultLabel: 'Engagement',    icon: Inbox, gate: 'all',   product: 'chat', feature: 'engagement',
        altPaths: ['/inbox', '/visitors', '/chat-inbox', '/legacy/visitors'] },
      { path: '/chatbot-setup',  labelKey: 'nav.items.chatbot_setup',  defaultLabel: 'Chatbot Setup', icon: Bot,   gate: 'admin', product: 'chat', feature: 'chatbot' },
    ],
  },
  {
    // Task 5 — its own group, one door down from AI Chat. `/landing-pages`
    // moved in UNCHANGED (same gate/product/feature, so the `_lapsed`
    // teardown treatment mapped onto it further down this file — keyed on
    // `item.path === '/landing-pages'`, not on which group holds it —
    // keeps working without any change there. `/reviews` is a SECOND door:
    // it already lives in "CRM & Marketing" (Marketing's own `altPaths`,
    // via the `/reviews` → `/marketing?tab=reviews` redirect in App.tsx),
    // and nothing here removes it from there — a tenant reviewing their
    // landing page can jump straight to the reviews they might feature on
    // it without leaving this group.
    labelKey: 'nav.groups.landing_pages', defaultLabel: 'Landing pages',
    accent: NAV_ACCENT.sky, // sky
    items: [
      { path: '/landing-pages', labelKey: 'nav.items.landing_pages',  defaultLabel: 'Landing Page',      icon: Globe, gate: 'admin', product: 'chat', feature: 'landing_pages' },
      { path: '/reviews',       labelKey: 'nav.items.landing_featured_reviews', defaultLabel: 'Featured reviews', icon: Star,  gate: 'admin', product: 'chat', feature: 'reviews' },
    ],
  },
  {
    labelKey: 'nav.groups.members_loyalty', defaultLabel: 'Members & Loyalty',
    accent: NAV_ACCENT.amber, // gold
    items: [
      // 4-hub consolidation. Each hub is a tabbed container — see
      // pages/hubs/* for the per-tab routing. Legacy paths like
      // /tiers, /offers, /referrals etc. still work; they redirect
      // into the right hub tab.
      { path: '/members',   labelKey: 'nav.items.members',   defaultLabel: 'Members',  icon: Users,    gate: 'all',   altPaths: ['/members/duplicates', '/segments'] },
      { path: '/program',   labelKey: 'nav.items.program',   defaultLabel: 'Program',  icon: Crown,    gate: 'admin', product: 'loyalty', altPaths: ['/tiers', '/benefits', '/earn-rate-events'] },
      { path: '/rewards',   labelKey: 'nav.items.rewards',   defaultLabel: 'Rewards',  icon: Gift,     gate: 'admin', product: 'loyalty', altPaths: ['/offers', '/referrals'] },
      { path: '/campaigns', labelKey: 'nav.items.campaigns', defaultLabel: 'Campaigns', icon: Mail,   gate: 'admin', product: 'loyalty', feature: 'campaigns', altPaths: ['/email-campaigns'] },
      // Scanning a member's card is the desk's loyalty work: listed here since 2026-11-09, still hidden with Operations.
      { path: '/scan',      labelKey: 'nav.items.scan',      defaultLabel: 'Scan',      icon: Scan,    gate: 'all',   home: 'Operations' },
    ],
  },
  {
    labelKey: 'nav.groups.bookings', defaultLabel: 'Bookings',
    accent: NAV_ACCENT.emerald, // emerald
    items: [
      // Reservations & Services each surface own resource. The List ↔ Calendar
      // toggle lives inside the page; the dropped /calendar legacy entry was
      // a duplicate of the in-page Timeline view.
      { path: '/bookings',          labelKey: 'nav.items.reservations',    defaultLabel: 'Reservations',     icon: BedDouble,     gate: 'all',   product: 'booking', altPaths: ['/bookings/calendar'] },
      { path: '/service-bookings',  labelKey: 'nav.items.services',        defaultLabel: 'Services',         icon: Scissors,      gate: 'all',   product: 'booking', altPaths: ['/service-bookings/calendar'] },
      { path: '/booking-rooms',     labelKey: 'nav.items.rooms_services',  defaultLabel: 'Rooms & Services', icon: Home,          gate: 'admin', product: 'booking', altPaths: ['/services'] },
      { path: '/service-masters',   labelKey: 'nav.items.masters',         defaultLabel: 'Masters',          icon: UserCog,       gate: 'admin', product: 'booking' },
      { path: '/booking-extras',    labelKey: 'nav.items.extras',          defaultLabel: 'Extras',           icon: Package,       gate: 'admin', product: 'booking', altPaths: ['/service-extras'] },
      { path: '/bookings/payments', labelKey: 'nav.items.payments',        defaultLabel: 'Payments',         icon: CreditCard,    gate: 'all',   product: 'booking' },
      { path: '/booking-promotions', labelKey: 'nav.items.stay_promotions', defaultLabel: 'Stay promotions', icon: TicketPercent, gate: 'admin', product: 'booking' },
    ],
  },
  {
    labelKey: 'nav.groups.crm_marketing', defaultLabel: 'CRM & Marketing',
    accent: NAV_ACCENT.pink, // pink
    items: [
      // 3-hub consolidation (was 4: Contacts / Pipeline / Campaigns /
      // Reviews). Each hub uses the same grid-home + breadcrumb-leaf
      // pattern as Settings / Chatbot Setup. Analytics deliberately
      // not surfaced in these hubs — pipeline reporting lives in
      // /analytics.
      //
      //   Leads     = Inquiries + Customers + Companies + Duplicates + Lead forms
      //   Deals     = Won deals working through fulfillment (4 quick-filter tiles)
      //   Marketing = Campaigns + Email Templates + Reviews
      //
      // Legacy paths redirect into the new hubs with ?tab= so
      // bookmarks survive — see App.tsx.
      { path: '/leads',    labelKey: 'nav.items.leads',     defaultLabel: 'Leads',     icon: FileText, gate: 'all',   altPaths: ['/contacts', '/pipeline', '/customers', '/guests', '/corporate', '/inquiries', '/lead-forms'] },
      { path: '/deals',     labelKey: 'nav.items.deals',     defaultLabel: 'Deals',     icon: Briefcase, gate: 'all' },
      { path: '/marketing', labelKey: 'nav.items.marketing', defaultLabel: 'Marketing', icon: Bell,     gate: 'admin', altPaths: ['/notifications', '/email-templates', '/reviews'] },
    ],
  },
  {
    labelKey: 'nav.groups.operations', defaultLabel: 'Operations',
    accent: NAV_ACCENT.cyan, // cyan
    items: [
      { path: '/planner',    labelKey: 'nav.items.planner',    defaultLabel: 'Planner',    icon: ClipboardList, gate: 'all',   feature: 'time_management' },
      { path: '/brands',     labelKey: 'nav.items.brands',     defaultLabel: 'Brands',     icon: Tags,          gate: 'admin', feature: 'brands' },
      { path: '/properties', labelKey: 'nav.items.properties', defaultLabel: 'Properties', icon: Building2,     gate: 'admin', altPaths: ['/venues'] },
    ],
  },
  {
    labelKey: 'nav.groups.system', defaultLabel: 'System',
    accent: NAV_ACCENT.slate, // slate
    items: [
      { path: '/billing',   labelKey: 'nav.items.billing',    defaultLabel: 'Billing',   icon: Receipt,    gate: 'admin' },
      { path: '/audit-log', labelKey: 'nav.items.audit_log',  defaultLabel: 'Audit Log', icon: ScrollText, gate: 'admin' },
      { path: '/system-status', labelKey: 'nav.items.system_status', defaultLabel: 'System status', icon: AlertTriangle, gate: 'admin' },
      { path: '/settings',  labelKey: 'nav.items.settings',   defaultLabel: 'Settings',  icon: Settings,   gate: 'admin' },
    ],
  },
]

// Flatten for route-gate mapping
const allNavItems = navGroups.flatMap(g => g.items)

export const routeGates: Record<string, NavGate> = Object.fromEntries(
  allNavItems.filter(i => i.gate !== 'all').map(i => [i.path, i.gate])
)

export function canAccess(gate: NavGate, staff: { role: string; can_manage_offers: boolean; can_view_analytics: boolean } | null): boolean {
  if (!staff) return gate === 'all'
  const isAdmin = staff.role === 'super_admin' || staff.role === 'manager'
  if (isAdmin) return true
  if (gate === 'all') return true
  if (gate === 'admin') return false
  return !!staff[gate]
}

/** A menu item as the side panel shows it: its gates applied, `_locked` when the plan lacks its feature. */
export type VisibleNavItem = NavItem & { _locked?: true; _lockedFeature?: string; _lapsed?: true }
export interface VisibleNavGroup extends Omit<NavGroup, 'items'> { items: VisibleNavItem[] }


const SIDEBAR_KEY = 'loyalty-sidebar-collapsed'
// v2 (2026-11-09): only the person's own open/close choices are kept. The first key also held every group the old
// auto-open had opened, which would have kept the whole menu open for everyone who ever used it.
const NAV_GROUPS_KEY = 'loyalty-nav-groups-v2'

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  // Industry Platform Plan Phase 3 — `vocab(defaultLabel)` returns an
  // industry-specific override (e.g. 'Reservations' → 'Appointments'
  // for beauty/medical) or null when no override applies. Wrap every
  // sidebar label resolution so the displayed string flexes per
  // industry while the `defaultLabel` identity (used by saved
  // hidden_nav_groups + allowed_nav_groups whitelists) stays
  // canonical. Whitelists never silently change meaning on industry
  // switch.
  const vocab = useVocabulary()
  // Industry Platform Plan Phase 4 — per-industry sidebar gating.
  // Every industry has memberships (owner's decision, 2026-09-29), so
  // no industry hides 'Members & Loyalty' any more. Beauty + medical
  // hide 'Deals' (B2B sales pipeline irrelevant to walk-in / clinical
  // practices). Restaurant hides 'Scan' (no NFC member card scanner);
  // medical keeps it — a clinic now issues the patient card it scans.
  // Hides are UNIONED with the existing org-wide `hidden_nav_groups`
  // (Settings → Sidebar Menu) and per-staff `allowed_nav_groups`
  // (Settings → Team). Industry rules ADD to what's hidden — they
  // never undo a customised hide. Hotel orgs see zero changes
  // (industry hide list is empty).
  const industryHiddenGroups = useIndustryHiddenGroups()
  const industryHiddenItems = useIndustryHiddenItems()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1')
  // The person's own open/close choices per group (navMenu.isGroupOpen decides the rest: the Dashboard's group, the
  // Workspaces launcher and the group of the page one is on open, the others headings). Kept across reloads.
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(NAV_GROUPS_KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches
  )
  const location = useLocation()
  const { user, staff } = useAuthStore()
  const { hasFeature, hasProduct, status: subStatus, data: subData } = useSubscription()
  const currentPlanLabel = (() => {
    const slug = subData?.plan?.slug
    const name = subData?.plan?.name
    return name || (slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : null)
  })()
  const settings = useSettings()
  /**
   * Admin-configured per-org sidebar visibility (Settings → Menu).
   * Hides whole nav groups for non-power-users. Overview + System
   * are never in this list — they're locked visible in the UI so
   * the user can always reach the Dashboard and Settings itself.
   */
  const hiddenNavGroups: string[] = Array.isArray(settings.hidden_nav_groups) ? settings.hidden_nav_groups : []
  // Hard-block: when subscription is EXPIRED / NO_PLAN, the wall used to
  // render as an overlay only — the page content underneath kept rendering
  // and firing API calls (queries, polls, websocket reconnects). On a long
  // session that meant the user could navigate around with broken
  // dashboards instead of seeing a clear "trial ended" screen, AND we
  // billed OpenAI / hit the DB for someone who shouldn't have access.
  // The /billing page is exempt so a user can still complete checkout to
  // restore access.
  const blockForSub = (subStatus === 'EXPIRED' || subStatus === 'NO_PLAN')
    && location.pathname !== '/billing'
    && staff?.role !== 'super_admin'
  // Known-good gate: only mount feature pages + fire background polls
  // when we can prove the subscription is good. Previously the LOADING
  // window (between SPA boot and /v1/auth/subscription resolving) had
  // blockForSub=false because status hadn't yet become 'EXPIRED' —
  // children rendered, Dashboard fired 10+ admin queries, all 403'd,
  // flooding the console. Treat anything other than ACTIVE/TRIALING/
  // LOCAL as "wait" and don't render children. Skip the gate on
  // /billing (own subscription-aware UI) and for super_admin.
  const subKnownGood = subStatus === 'ACTIVE' || subStatus === 'TRIALING' || subStatus === 'PAST_DUE_GRACE' || subStatus === 'LOCAL'
  const onBilling = location.pathname.startsWith('/billing')
  const allowRender = subKnownGood
    || (staff?.role === 'super_admin' && !onBilling)
    || location.pathname.startsWith('/login')
  // Task 10b round 1 (review correction): NOT folded into allowRender
  // itself, because allowRender ALSO gates the background polling stack
  // below (useRealtimeEvents, ['brands'], ['settings-logo'],
  // ['chat-inbox-stats-sidebar']) — a cancelled/expired tenant on
  // /landing-pages would re-enable every one of those, each 403'ing on
  // repeat (realtime polls every 5s), each 403 dispatching
  // subscription:expired, each of THOSE re-invalidating
  // subscription-status. That is the exact "restarts polling for the
  // tenant it was meant to stop" the round-1 review caught round 0's
  // fix doing. This variable ONLY controls whether {children} mounts
  // (see its one use, below) — LandingPages.tsx's own
  // landingAccessDecision needs that much to render 'wait'/'teardown'/
  // 'redirect' at all, exactly as /billing needs it for its own
  // subscription-aware UI — and nothing else reads it.
  const allowRenderContent = allowRender || onBilling || location.pathname.startsWith('/landing-pages')
  const roleName = staff?.role === 'super_admin' ? 'Admin' : staff?.role === 'manager' ? 'Manager' : staff?.role ? staff.role.charAt(0).toUpperCase() + staff.role.slice(1) : ''
  // useRealtimeEvents polls /v1/admin/realtime/poll every 5 s. Gate
  // it on subKnownGood so an EXPIRED-trial user doesn't flood the
  // console + server logs with 403s while staring at the wall.
  const { connected, events } = useRealtimeEvents(allowRender)
  // CRM Phase 6: poll the tasks list every minute and fire a browser
  // notification when a task is 5 min from due / due now. Disabled
  // during the subscription wall so we don't hit the API for blocked
  // users. Permission state is owned by the user — see Engagement
  // Hub's "Enable notifications" prompt for the request UX.
  useTaskReminders(allowRender && !!user)
  const [showNotifPanel, setShowNotifPanel] = useState(false)
  const [seenCount, setSeenCount] = useState(0)
  const notifRef = useRef<HTMLDivElement>(null)
  const unseenCount = Math.max(0, events.length - seenCount)

  // Force sidebar labels visible on mobile — drawer is always expanded.
  const displayCollapsed = isMobile ? false : collapsed

  // Hydrate the brand store on app load. Single-brand orgs still benefit:
  // the BrandSwitcher hides itself when brands.length <= 1, but having the
  // brand list lets pages like Settings → Brands render without a flash.
  const setBrands = useBrandStore(s => s.setBrands)
  useQuery({
    queryKey: ['brands'],
    queryFn: () => api.get<{ data: BrandSummary[] }>('/v1/admin/brands').then(r => r.data),
    // Gated on allowRender so we don't fire during LOADING (would 403)
    // or after EXPIRED. Same gate as children rendering — single source
    // of truth for "can this org talk to admin endpoints?".
    enabled: !!staff && allowRender,
    staleTime: 60_000,
    select: (d) => {
      setBrands(d.data ?? [])
      return d
    },
  })

  // The admin styles (Glass) apply only inside the signed-in admin: mark
  // <html> while this shell is mounted, before the first paint. The login
  // page, member portal and Appointments share <html> and stay unmarked.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-shell', 'admin')
    return () => root.removeAttribute('data-shell')
  }, [])

  // Track viewport — below 1024px the sidebar becomes an off-canvas drawer
  // and a bottom nav is shown. Desktop behavior is untouched.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 1023px)')
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  // Close the mobile drawer on navigation.
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  // Lock body scroll when drawer is open on mobile.
  useEffect(() => {
    if (isMobile && mobileOpen) {
      document.body.classList.add('mobile-drawer-open')
      return () => document.body.classList.remove('mobile-drawer-open')
    }
  }, [isMobile, mobileOpen])

  // "Find in menu": typed words narrow every group to its matching items (navMenu.menuMatches); Escape clears it, and
  // so does opening a page (the words belong to the page they were typed on).
  const [menuSearch, setMenuSearch] = useState({ path: location.pathname, q: '' })
  const menuQuery = menuSearch.path === location.pathname ? menuSearch.q : ''
  const setMenuQuery = (q: string) => setMenuSearch({ path: location.pathname, q })

  // Persist group state across reloads so a collapse sticks.
  useEffect(() => {
    try { localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify(expandedGroups)) } catch {}
  }, [expandedGroups])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifPanel(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const toggleSidebar = () => {
    const next = !collapsed
    setCollapsed(next)
    localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0')
  }

  // Flips what the person sees: the group's current state comes from isGroupOpen, so the first press on a group that
  // is open by default closes it (and the reverse), never a press that changes nothing.
  const toggleGroup = (label: string, isCurrentlyOpen: boolean) => {
    if (displayCollapsed) return
    setExpandedGroups(prev => ({ ...prev, [label]: !isCurrentlyOpen }))
  }

  const { data: settingsData } = useQuery({
    queryKey: ['settings-logo'],
    queryFn: () => api.get('/v1/admin/settings').then(r => r.data),
    staleTime: 5 * 60 * 1000,
    // Gated on allowRender — without this, an EXPIRED-trial user 403s
    // every initial page load fetching the navbar logo.
    enabled: allowRender,
  })

  // The user as the server knows it now (/v1/auth/me). A session signed in before the appointments workspace existed
  // — or before the organisation's plan changed — still carries the user it signed in with, and nothing else ever
  // refreshes it (owner, 2026-10-07: "I still don't see it"). The way into HexaTech Appointments follows this answer,
  // and the stored user is brought up to date with it for every other screen.
  const { data: freshMe } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => api.get('/v1/auth/me').then(r => r.data),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: !!user && user.user_type !== 'member',
  })
  useEffect(() => {
    if (freshMe) useAuthStore.getState().refreshUser(freshMe)
  }, [freshMe])
  const liveUser = freshMe && user ? { ...user, workspaces: freshMe.workspaces } : user

  // Sidebar unread badge for chat inbox: total unread visitor messages across
  // all open conversations. Polled every 15s. Gated on allowRender so it
  // doesn't fire during LOADING (would 403 for EXPIRED-trial users before
  // useSubscription resolved) or after the wall goes up.
  const { data: chatStats } = useQuery({
    queryKey: ['chat-inbox-stats-sidebar'],
    queryFn: () => api.get('/v1/admin/chat-inbox/stats').then(r => r.data),
    refetchInterval: 15000,
    staleTime: 10000,
    enabled: allowRender,
  })
  const chatUnread: number = chatStats?.unread_messages || 0

  // Favicon dot — flip the favicon to a "has unread" version when count > 0.
  // Uses canvas to draw a red dot on the existing favicon so we don't need
  // a second image file shipped in /public.
  useEffect(() => {
    const link: HTMLLinkElement | null = document.querySelector("link[rel~='icon']")
    if (!link) return
    if (!(link as any)._origHref) (link as any)._origHref = link.href
    const orig = (link as any)._origHref as string
    if (chatUnread <= 0) {
      link.href = orig
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 32; canvas.height = 32
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0, 32, 32)
      ctx.beginPath()
      ctx.arc(24, 8, 7, 0, Math.PI * 2)
      ctx.fillStyle = '#ef4444'
      ctx.fill()
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke()
      try { link.href = canvas.toDataURL('image/png') } catch {}
    }
    img.onerror = () => {}
    img.src = orig
  }, [chatUnread])

  // Listen for 403 subscription:expired events from API interceptor.
  // Two things happen on receipt:
  //   1. Cancel ALL in-flight queries — kills stragglers that beat the
  //      allowRender gate on initial load. Without this, queries that
  //      fired in the LOADING window keep resolving into the console
  //      with 403 errors even after the wall comes up.
  //   2. Invalidate subscription-status so useSubscription re-fetches
  //      and flips the status to EXPIRED, raising the wall.
  const qc = useQueryClient()
  useEffect(() => {
    const handler = () => {
      // Task 10b: /landing-pages' own queries (landing-page-status,
      // landing-onboarding, landing-page) must survive this. The blanket
      // cancelQueries() below exists to kill "stragglers that beat the
      // allowRender gate" — queries that started firing in the brief
      // LOADING window before the wall comes up, on a route where that
      // wall is about to hide everything anyway. /landing-pages is now
      // deliberately EXEMPTED from allowRender/SubscriptionWall (see
      // above) for exactly the cancelled/expired tenant this event fires
      // for, so its queries are not stragglers — they are the fetch
      // LandingPages.tsx's own landingAccessDecision is waiting on.
      // Un-scoped, this cancelled that fetch mid-request the moment any
      // OTHER still-403ing dashboard widget (setup/status, brands,
      // tasks, chat-inbox/stats, ...) dispatched this same event — a
      // cancelled query reports isLoading:false / data:undefined, which
      // `landingAccessDecision` correctly reads as "nothing confirmed
      // yet" but this component was reading as "confirmed nothing to
      // tear down", bouncing a legitimate teardown-eligible tenant
      // straight back to "/" — the precise failure this whole task
      // exists to fix, reintroduced by an unrelated widget's refusal.
      // A late widget refusal must leave the price list and recovery status on /billing intact.
      if (!location.pathname.startsWith('/landing-pages') && !location.pathname.startsWith('/billing')) {
        qc.cancelQueries()
      }
      qc.invalidateQueries({ queryKey: ['subscription-status'] })
    }
    window.addEventListener('subscription:expired', handler)
    return () => window.removeEventListener('subscription:expired', handler)
  }, [qc, location.pathname])

  // 402 feature:locked events are now handled by <UpgradeFeatureModal />
  // (mounted at the end of this component's return tree). It listens to
  // the same window event the api.ts interceptor dispatches AND the
  // sidebar-locked-item click handler dispatches, so a single component
  // renders the upgrade UX regardless of trigger origin. The earlier
  // toast-only handler was replaced because a modal converts better.

  const logoUrl = (() => {
    const groups = settingsData?.settings
    if (!groups || typeof groups !== 'object') return null
    for (const group of Object.values(groups) as any[][]) {
      if (!Array.isArray(group)) continue
      const found = group.find((s: any) => s.key === 'company_logo')
      if (found?.value) return resolveImage(found.value as string)
    }
    return null
  })()

  const handleLogout = async () => {
    // Unified logout path — see lib/logout.ts. Server PAT revoke +
    // queryClient.clear + persisted-store clear + redirect, in that
    // order, so cross-tenant cache + PII don't survive the navigation.
    await logoutAndRedirect()
  }

  // Filter groups in 4 layers, in order:
  //   1. Per-user whitelist (Settings → Team) — for non-admin staff
  //      with an `allowed_nav_groups` list set, ONLY those groups
  //      are visible. Admin roles (super_admin, manager) skip this
  //      filter so they always see everything. Overview + System
  //      are exempt regardless (Dashboard + Settings must always
  //      be reachable).
  //   2. Org-wide hidden list (Settings → Menu) — applied next.
  //   3. Per-item role + product + feature gates.
  //   4. the venue's industry (`industryGating.ts`) — never undone by the three above.
  const ALWAYS_VISIBLE = new Set(['Overview', 'System'])
  // Phase 4 — item-level always-visible guard. Mirrors the group-level
  // ALWAYS_VISIBLE protection one layer down: even if a future
  // INDUSTRY_HIDDEN_ITEMS map accidentally lists 'Dashboard' or
  // 'Settings', they MUST render. Dashboard is the landing page;
  // Settings is the way out. Hiding either would lock the admin out of
  // their workspace.
  const ALWAYS_VISIBLE_ITEMS = new Set(['Dashboard', 'Settings'])
  const isAdmin = staff?.role === 'super_admin' || staff?.role === 'manager'
  const userAllowed = Array.isArray(staff?.allowed_nav_groups) ? staff!.allowed_nav_groups! : null
  const hasPerUserWhitelist = !isAdmin && userAllowed && userAllowed.length > 0

  // Whether a group's three switches let it show: the staff member's allowed groups, the organisation's hidden groups
  // and the industry's. Asked of each group, and again of each item that moved out of its `home` (2026-11-09 menu), so
  // a moved item still hides exactly where it hid before.
  const groupShows = (label: string) => {
    // Identity stays in English (`defaultLabel`) so the saved
    // whitelist + hidden-list keys are language-stable. Only the
    // displayed text comes from i18n / vocabulary.
    if (ALWAYS_VISIBLE.has(label)) return true
    if (hasPerUserWhitelist && !userAllowed!.includes(label)) return false
    if (hiddenNavGroups.includes(label)) return false
    // Phase 4 — industry hide. Unioned with the org-wide list
    // above so admin customisations stay in effect; never undone
    // by industry. Empty array for hotel = no change.
    if (industryHiddenGroups.includes(label)) return false
    return true
  }

  const visibleGroups = navGroups
    .filter(group => (
      // The launcher is a container: each tile answers to its own home group. Only the organisation can hide it whole.
      group.layout === 'apps' ? !hiddenNavGroups.includes(group.defaultLabel) : groupShows(group.defaultLabel)
    ))
    .map(group => ({
      ...group,
      items: group.items
        .filter(item => {
          if (item.home && !groupShows(item.home)) return false
          if (!canAccess(item.gate, staff)) return false
          if (item.product && !hasProduct(item.product)) return false
          // The way into a workspace: wherever the organisation has it (Appointments with services or not, owner 2026-10-06).
          if (item.workspace && !showsWorkspaceLink(liveUser, item.workspace)) return false
          // Phase 4 — per-industry item hide (Deals for beauty/medical,
          // Scan for medical/restaurant). Matches canonical English
          // defaultLabel; vocabulary relabel happens AFTER this filter.
          // Guard: never let an industry hide rule strip a load-bearing
          // item (Dashboard, Settings) — same defensive pattern as
          // ALWAYS_VISIBLE at the group level above.
          if (!ALWAYS_VISIBLE_ITEMS.has(item.defaultLabel) && industryHiddenItems.includes(item.defaultLabel)) return false
          return true
        })
        // Feature gate: don't drop the item — render it as `_locked` so
        // the user sees it exists and can be unlocked by upgrading. The
        // sidebar renderer greys it, adds a lock badge, and routes the
        // click into the UpgradeFeatureModal via the feature:locked
        // event. Hiding entirely killed discoverability and felt like
        // bugs ("where did Planner go?"); the visible-locked pattern is
        // standard SaaS conversion UX.
        .map(item => (
          item.feature && !hasFeature(item.feature)
            ? { ...item, _locked: true as const, _lockedFeature: item.feature }
            : item
        ))
        // Task 11 — the lapsed-subscription case the two gates above
        // cannot see. Nothing clears `plan_features`/`entitled_products`
        // when a subscription expires or is cancelled (ExpireTrials and
        // CheckSubscription both write only the status column), so an org
        // that was ever Enterprise still reports `hasProduct('chat')` and
        // `hasFeature('landing_pages')` as TRUE after it stops paying —
        // the filter above keeps the item, and the `_locked` map above
        // leaves it looking exactly like a fully paid feature. Clicking it
        // then lands on a teardown-only screen, which is the opposite of
        // what the sidebar just promised.
        //
        // `landingEntitled` is the SAME predicate `LandingPages.tsx` uses
        // to make that teardown decision (it also requires a subscription
        // status `check.subscription` would let through), so the sidebar
        // and the screen cannot disagree about whether this tenant is
        // entitled.
        //
        // `_lapsed`, NOT `_locked`: a locked item renders as a button that
        // fires `feature:locked` and never navigates, and this tenant's
        // route to the Unpublish button is the one thing that must always
        // survive a cancellation (routes/api.php keeps `unpublish` outside
        // both gates for exactly this reason). So it stays a real Link and
        // only the STYLING becomes locked — dimmed, lock badge, and a
        // tooltip that says what is and is not still possible.
        //
        // Round 2: `_lapsed` now OVERRIDES `_locked` rather than yielding
        // to it. The old `!('_locked' in item)` guard meant a tenant whose
        // plan genuinely dropped `landing_pages` — the downgraded-but-still-
        // paying cohort, the exact one routes/api.php names as the reason
        // `unpublish` sits outside the entitlement gate — got the
        // non-navigating locked BUTTON and had no way into the teardown
        // screen at all except by typing the URL. `landingNavTreatment`
        // holds that precedence so it can be tested — vitest is
        // `environment: 'node'` and cannot render this file — and the
        // renderer below completes it by making `locked` yield to `lapsed`.
        // The `_locked` flag is deliberately left in place rather than
        // overwritten to `false`: narrowing it to a literal makes tsc read
        // the whole union as `false` and reject the renderer's own
        // `it._locked === true` test.
        .map(item => {
          if (item.path !== '/landing-pages') return item

          const treatment = landingNavTreatment({
            featureLocked: '_locked' in item && item._locked === true,
            entitled: landingEntitled(subStatus, hasFeature('landing_pages'), hasProduct('chat')),
          })

          return treatment === 'lapsed' ? { ...item, _lapsed: true as const } : item
        }),
    }))
    .filter(group => group.items.length > 0)

  // The 2026-11-09 menu's view of the groups: the page's own group, and while "Find in menu" holds words, only the
  // items they match (in the item's label or its group's), each group with at least one.
  const activeItem = activeItemOf(visibleGroups, location.pathname)
  const activeGroup = activeItem?.group ?? null
  const searching = !displayCollapsed && menuQuery.trim() !== ''
  const groupLabelOf = (labelKey: string, defaultLabel: string) => vocab(defaultLabel) ?? t(labelKey, defaultLabel)
  const itemLabelOf = (it: { labelKey: string; defaultLabel: string; shortKey?: string; shortLabel?: string }) =>
    `${vocab(it.defaultLabel) ?? t(it.labelKey, it.defaultLabel)} ${it.shortKey ? t(it.shortKey, it.shortLabel ?? '') : ''}`
  const shownGroups = searching
    ? visibleGroups
        .map(g => ({ ...g, items: g.items.filter(it => menuMatches(menuQuery, itemLabelOf(it), groupLabelOf(g.labelKey, g.defaultLabel))) }))
        .filter(g => g.items.length > 0)
    : visibleGroups
  // An accent as a translucent wash: "#rrggbb" → rgba with the alpha given (the active item's tint, the dot's glow).
  const tintOf = (accent: string) => (a: number) => {
    const hex = accent.replace('#', '')
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return `rgba(${r},${g},${b},${a})`
  }

  // A tile of the Workspaces launcher: the workspace's icon in its own colour above its short name ("Loyalty"); the
  // full name ("HexaTech Loyalty") is its accessible name and tooltip. A workspace the plan locks is the same dead
  // upgrade button as a locked item (it never navigates; UpgradeFeatureModal answers).
  const renderAppTile = (it: (typeof visibleGroups)[number]['items'][number]) => {
    const { path, labelKey: itemLabelKey, defaultLabel: itemDefault, icon: Icon } = it
    const fullName = vocab(itemDefault) ?? t(itemLabelKey, itemDefault)
    const short = it.shortKey ? t(it.shortKey, it.shortLabel ?? fullName) : fullName
    const colour = it.tint ?? NAV_ACCENT.teal
    const wash = tintOf(colour)
    const locked = '_locked' in it && it._locked === true
    const lockedFeature = ('_lockedFeature' in it ? it._lockedFeature : null) as string | null
    const active = !locked && activeItem?.path === path
    const style = {
      '--app-tint': colour,
      '--app-ink': GLASS_NAV_ACCENT_TEXT[colour] ?? colour,
      '--app-ink-light': LIGHT_NAV_ACCENT_TEXT[colour] ?? colour,
      '--app-wash': wash(active ? 0.2 : 0.08),
      '--app-wash-hover': wash(0.16),
      '--app-ring': wash(active ? 0.6 : 0),
    } as CSSProperties
    const inner = (
      <>
        <span className="nav-app-icon flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: wash(0.18) }}>
          <Icon size={15} aria-hidden="true" />
        </span>
        <span className="block w-full truncate text-[11.5px] font-semibold leading-tight text-hx-e0e0e0">{short}</span>
        {locked && <Lock size={10} className="absolute right-2 top-2 text-primary-400/80" aria-hidden="true" />}
      </>
    )
    const className = clsx('nav-app-tile group relative flex flex-col items-start gap-1.5 rounded-xl px-2.5 py-2 text-left', locked && 'opacity-60')
    if (locked) {
      return (
        <button
          key={path}
          type="button"
          title={t('nav_locked.tooltip_collapsed', '{{label}} — upgrade to unlock', { label: fullName })}
          aria-label={t('nav_locked.aria_label', '{{label}} — locked, upgrade to unlock', { label: fullName })}
          onClick={() => {
            window.dispatchEvent(new CustomEvent('feature:locked', {
              detail: {
                feature: lockedFeature,
                plan: currentPlanLabel,
                upgradeUrl: null,
                message: t('nav_locked.dispatch_message', '{{label}} is not included in your current plan.', { label: fullName }),
              },
            }))
          }}
          className={className}
          style={style}
        >
          {inner}
        </button>
      )
    }
    return (
      <Link
        key={path}
        to={path}
        title={fullName}
        aria-label={fullName}
        aria-current={active ? 'page' : undefined}
        onMouseEnter={() => preloadRoute(path)}
        onFocus={() => preloadRoute(path)}
        onPointerDown={() => preloadRoute(path)}
        className={className}
        data-nav-active={active ? '' : undefined}
        style={style}
      >
        {inner}
      </Link>
    )
  }


  // One item of a list group (and of a search's results): a link, the dead upgrade button of a locked feature, or
  // the dimmed-but-reachable link of a lapsed landing page. `accent` and `tint` are its group's.
  const renderItem = (it: (typeof visibleGroups)[number]['items'][number], accent: string, tint: (a: number) => string) => {
    const { path, labelKey: itemLabelKey, defaultLabel: itemDefault, icon: Icon } = it
    const itemLabel = vocab(itemDefault) ?? t(itemLabelKey, itemDefault)
    // Task 11: "locked-looking, still reachable" — see the
    // `_lapsed` map above. Deliberately does NOT suppress
    // `active`: this tenant can genuinely still be ON the
    // page, and the sidebar should say so.
    const lapsed = '_lapsed' in it && it._lapsed === true
    // Round 2 (M2): LAPSED WINS, and this is the half of that
    // precedence the map cannot express. A `_locked` item
    // renders as a <button> below whose only action dispatches
    // `feature:locked` — it never navigates — so leaving
    // `locked` true for a lapsed item is what left the
    // downgraded-but-still-paying tenant with no route to the
    // Unpublish button at all. `landingNavTreatment` only ever
    // sets `_lapsed` on a tenant who is genuinely unentitled,
    // so nothing entitled can reach this branch.
    const locked = !lapsed && '_locked' in it && it._locked === true
    const lockedFeature = ('_lockedFeature' in it ? it._lockedFeature : null) as string | null
    // The one item the page belongs to (navMenu.activeItemOf: the longest matching address wins).
    const active = !locked && activeItem?.path === path
    const badge = !locked && path === '/engagement' && chatUnread > 0 ? chatUnread : 0

    // Locked items render as a button (no Link) so React
    // Router doesn't navigate to a 402-only route. Click
    // fires the same `feature:locked` event the api.ts
    // interceptor uses for server-side 402s — the
    // UpgradeFeatureModal listens to both paths.
    if (locked) {
      // Build an accessible name so screen readers
      // announce the lock state — `title` alone is
      // inaccessible (many screen readers + mobile
      // assistive tech ignore it). All three strings
      // (tooltip, aria-label, dispatch message) flow
      // through i18n with English defaults so untranslated
      // locales fall back gracefully.
      const ariaLabel = t('nav_locked.aria_label', '{{label}} — locked, upgrade to unlock', { label: itemLabel })
      const tooltipCollapsed = t('nav_locked.tooltip_collapsed', '{{label}} — upgrade to unlock', { label: itemLabel })
      const tooltipExpanded = t('nav_locked.tooltip_expanded', 'Upgrade to unlock this feature')
      const dispatchMessage = t('nav_locked.dispatch_message', '{{label}} is not included in your current plan.', { label: itemLabel })
      return (
        <button
          key={path}
          type="button"
          title={displayCollapsed ? tooltipCollapsed : tooltipExpanded}
          aria-label={ariaLabel}
          onClick={() => {
            // Pass current plan + a feature-specific
            // message so the modal can render the
            // "Your plan: …" line correctly and the
            // throttle's same-feature key dedupes
            // server-side 402s arriving moments later.
            window.dispatchEvent(new CustomEvent('feature:locked', {
              detail: {
                feature: lockedFeature,
                plan: currentPlanLabel,
                upgradeUrl: null,
                message: dispatchMessage,
              },
            }))
          }}
          className={clsx(
            'w-[calc(100%-12px)] flex items-center gap-2.5 py-2 mx-1.5 rounded-lg transition-colors text-[13px] font-medium relative',
            displayCollapsed ? 'justify-center px-0' : 'px-3',
            'text-t-secondary/70 hover:text-white hover:bg-white/4',
          )}
        >
          <Icon size={17} className="shrink-0 opacity-70" aria-hidden="true" />
          {!displayCollapsed && (
            <>
              <span className="truncate flex-1 text-left">{itemLabel}</span>
              <Lock size={11} className="shrink-0 text-primary-400/80" aria-hidden="true" />
            </>
          )}
          {displayCollapsed && (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-primary-500/80" aria-hidden="true" />
          )}
        </button>
      )
    }

    // Task 11 — the lapsed tenant's tooltip/accessible name.
    // Says both halves out loud: the builder is gone, taking
    // the page down is not. Written for someone who has just
    // stopped paying and wants to know whether their page is
    // still on the internet.
    // D9: worded conditionally on purpose. The old copy
    // promised a takedown outright, and for a lapsed tenant
    // whose page is a draft — or who has already unpublished
    // — `landingAccessDecision` returns 'redirect' and the
    // click bounces to the dashboard. "If your page is still
    // live" is the honest version of the same reassurance.
    const lapsedTooltip = t('nav_lapsed.tooltip', 'Not in your plan any more — if your page is still live, you can take it offline')
    const lapsedAria = t('nav_lapsed.aria_label', '{{label}} — not in your plan any more; if your page is still live, you can take it offline', { label: itemLabel })

    return (
      <Link
        key={path}
        to={path}
        title={lapsed ? lapsedTooltip : (displayCollapsed ? itemLabel : undefined)}
        aria-label={lapsed ? lapsedAria : undefined}
        onMouseEnter={() => preloadRoute(path)}
        onFocus={() => preloadRoute(path)}
        onPointerDown={() => preloadRoute(path)}
        className={clsx(
          'flex items-center gap-2.5 py-2 mx-1.5 rounded-lg transition-colors text-[13px] font-medium relative',
          displayCollapsed ? 'justify-center px-0' : 'px-3',
          !active && !lapsed && 'text-t-secondary hover:text-white hover:bg-dark-surface2',
          // Matches the `_locked` button's own muted treatment
          // above, so "you do not have this" reads the same
          // whichever of the two reasons produced it.
          !active && lapsed && 'text-t-secondary/70 hover:text-white hover:bg-white/4',
        )}
        data-nav-active={active ? '' : undefined}
        style={active ? {
          background: tint(0.16),
          // Glass shows the text one shade lighter (theme/glass.css
          // sets --nav-active-text); Classic keeps the accent.
          color: `var(--nav-active-text, ${accent})`,
          boxShadow: `inset 2px 0 0 ${accent}`,
          '--nav-accent-glass': GLASS_NAV_ACCENT_TEXT[accent] ?? accent,
          '--nav-accent-light': LIGHT_NAV_ACCENT_TEXT[accent] ?? accent,
        } as CSSProperties : undefined}
      >
        <Icon size={17} className={clsx('shrink-0', lapsed && !active && 'opacity-70')} />
        {!displayCollapsed && <span className="truncate flex-1">{itemLabel}</span>}
        {lapsed && (
          displayCollapsed ? (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-primary-500/80" aria-hidden="true" />
          ) : (
            <Lock size={11} className="shrink-0 text-primary-400/80" aria-hidden="true" />
          )
        )}
        {badge > 0 && (
          displayCollapsed ? (
            <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full" />
          ) : (
            <span className="ml-auto bg-red-500 text-on-fill text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1.5 flex items-center justify-center">
              {badge > 99 ? '99+' : badge}
            </span>
          )
        )}
      </Link>
    )
  }

  if (user?.loyalty_scan_only || freshMe?.loyalty_scan_only) return <Navigate to="/loyalty/partner" replace />
  return (
    <div className="hx-shell flex h-screen bg-dark-bg">
      {/* Global Cmd+K search lives in <GlobalSearch /> further down.
          Was previously duplicated with a <MemberQuickSearch /> here;
          both listened for Cmd+K simultaneously and the lower-z backdrop
          stayed open behind the foreground modal, covering the sidebar
          and eating every nav click until dismissed. See comment near
          the top of this file. */}

      {/* Mobile drawer backdrop */}
      <div
        onClick={() => setMobileOpen(false)}
        className={clsx(
          'fixed inset-0 bg-black/60 z-40 lg:hidden transition-opacity duration-300',
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        )}
        aria-hidden="true"
      />

      {/* Sidebar */}
      <aside className={clsx(
        'hx-sidebar mobile-drawer flex flex-col bg-dark-surface text-white shrink-0 border-r border-dark-border',
        // Mobile: fixed off-canvas drawer, wide w-72
        'fixed inset-y-0 left-0 z-50 w-72 transform',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
        // Desktop: in-flow column, translate cleared, width based on collapsed pref
        'lg:relative lg:z-auto lg:translate-x-0 lg:transition-all lg:duration-300',
        collapsed ? 'lg:w-[60px]' : 'lg:w-60'
      )}>
        {/* Logo */}
        <div className={clsx('flex items-center border-b border-dark-border h-14', displayCollapsed ? 'justify-center px-2' : 'gap-3 px-4')}>
          {logoUrl ? (
            <img src={logoUrl} alt="Logo" className={clsx('rounded-lg object-contain shrink-0', displayCollapsed ? 'h-7 w-7 object-cover' : 'h-8 max-w-[140px]')} />
          ) : (
            <>
              <div className="w-7 h-7 bg-primary-500 rounded-lg flex items-center justify-center shrink-0">
                <Hotel size={15} />
              </div>
              {!displayCollapsed && <span className="font-bold text-sm truncate">{vocab('Hotel Loyalty') ?? 'Hotel Loyalty'}</span>}
            </>
          )}
          {/* Mobile close button */}
          <button
            onClick={() => setMobileOpen(false)}
            className="ml-auto p-1.5 text-t-secondary hover:text-white rounded-lg hover:bg-dark-surface2 transition-colors lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Nav — the 2026-11-09 menu: "Find in menu", then the groups as an accordion (navMenu.isGroupOpen: the
            Dashboard's group, the Workspaces launcher and the page's own group open, the rest headings that show how
            many pages they hold). A closed group keeps its items in the page, inert, so it can open with a slide. */}
        <nav className="flex-1 py-2 overflow-y-auto overflow-x-hidden" aria-label={t('nav.menu_label', 'Main menu')}>
          {!displayCollapsed && (
            <div className="px-2.5 pb-2 pt-0.5">
              <label className="relative flex items-center">
                <Search size={13} className="absolute left-2.5 text-t-muted pointer-events-none" aria-hidden="true" />
                <input
                  type="search"
                  value={menuQuery}
                  onChange={e => setMenuQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape') setMenuQuery('') }}
                  placeholder={t('nav.find_placeholder', 'Find in menu')}
                  aria-label={t('nav.find_label', 'Find a page in the menu')}
                  className="nav-find w-full h-8 pl-8 pr-2 rounded-lg bg-dark-surface2 border border-dark-border text-[12px] text-white placeholder:text-t-muted focus:outline-hidden focus:ring-2 focus:ring-primary-400/60 transition-shadow"
                />
              </label>
            </div>
          )}
          {searching && shownGroups.length === 0 && (
            <p className="px-4 py-3 text-xs text-t-muted" role="status">{t('nav.find_none', 'No page matches “{{query}}”.', { query: menuQuery.trim() })}</p>
          )}
          {shownGroups.map(({ labelKey, defaultLabel, items, accent, layout }) => {
            // Phase 3 fallback chain: vocab(defaultLabel) — the industry's English word — then t(labelKey). The
            // defaultLabel stays the IDENTITY key of the saved hidden_nav_groups / allowed_nav_groups and of the
            // person's open/close choice; vocabulary is rendering only, so switching industry never changes what an
            // organisation has hidden.
            const groupLabel = groupLabelOf(labelKey, defaultLabel)
            const isOpen = isGroupOpen(defaultLabel, expandedGroups, activeGroup, { iconsOnly: displayCollapsed, searching })
            const tint = tintOf(accent)
            const listId = `nav-group-${defaultLabel.toLowerCase().replace(/[^a-z]+/g, '-')}`
            const holdsActive = activeGroup === defaultLabel
            return (
              <div key={defaultLabel} className="mb-2 last:mb-1" data-nav-group="" style={{ '--nav-accent-light': LIGHT_NAV_ACCENT_TEXT[accent] ?? accent } as CSSProperties}>
                {/* Group header — coloured dot, the label, how many pages a closed group holds, and the chevron.
                    The icon-only side panel shows a thin accent line instead. */}
                {!displayCollapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(defaultLabel, isOpen)}
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    disabled={searching}
                    className="flex items-center gap-2 w-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] hover:bg-white/2 rounded-lg transition-colors group disabled:cursor-default"
                    style={{ color: `var(--nav-label-text, ${tint(0.9)})` }}
                  >
                    <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', holdsActive && !isOpen && 'nav-dot-live')} style={{ background: accent, boxShadow: `0 0 8px ${tint(0.5)}` }} />
                    <span className="flex-1 text-left">{groupLabel}</span>
                    {!isOpen && (
                      <span className="text-[10px] font-semibold tabular-nums normal-case tracking-normal text-t-muted" aria-hidden="true">{items.length}</span>
                    )}
                    <ChevronDown size={11} className={clsx('transition-transform duration-300 opacity-50 group-hover:opacity-100', isOpen ? '' : '-rotate-90')} />
                  </button>
                ) : (
                  <div className="h-0.5 mx-3 my-2 rounded-full" style={{ background: tint(0.4) }} />
                )}

                <div id={listId} className={clsx('nav-collapse grid', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                  <div className="min-h-0 overflow-hidden" inert={!isOpen} data-nav-closed={isOpen ? undefined : ''}>
                    {layout === 'apps' && !displayCollapsed ? (
                      <div className="grid grid-cols-2 gap-1.5 px-2.5 pt-1 pb-1.5">
                        {items.map(it => renderAppTile(it))}
                      </div>
                    ) : (
                      items.map(it => renderItem(it, it.tint ?? accent, it.tint ? tintOf(it.tint) : tint))
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Collapse toggle — desktop only */}
        <button
          onClick={toggleSidebar}
          className="absolute -right-3 top-16 w-6 h-6 bg-dark-surface border border-dark-border rounded-full hidden lg:flex items-center justify-center text-t-secondary hover:text-white hover:bg-dark-surface2 transition-colors z-10"
        >
          {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>

        {/* Plan badge */}
        <SidebarPlanBadge collapsed={displayCollapsed} />

        {/* User + logout */}
        <div className="border-t border-dark-border p-3">
          <Link to="/account/connections" title="Connected apps" onClick={() => setMobileOpen(false)}
            className={clsx('mb-3 flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-t-secondary hover:bg-dark-surface2 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-400', displayCollapsed && 'justify-center')}>
            <Link2 size={15} aria-hidden="true" />
            {!displayCollapsed && 'Connected apps'}
          </Link>
          {!displayCollapsed && (
            <div className="flex items-center gap-2 mb-2.5">
              <div className="w-7 h-7 bg-primary-500 rounded-full flex items-center justify-center text-xs font-bold shrink-0">
                {user?.name?.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-medium truncate">{user?.name}</p>
                  {roleName && <span className="text-[9px] px-1 py-0.5 rounded-sm bg-primary-500/20 text-primary-400 font-medium shrink-0">{roleName}</span>}
                </div>
                <p className="text-[10px] text-t-muted truncate">{user?.email}</p>
              </div>
            </div>
          )}
          <div className={clsx('flex items-center gap-3', displayCollapsed ? 'flex-col' : 'justify-between')}>
            <button
              onClick={handleLogout}
              title={displayCollapsed ? t('topbar.logout', 'Log out') : undefined}
              className={clsx('flex items-center gap-2 text-t-secondary hover:text-white text-xs transition-colors', displayCollapsed ? 'justify-center w-full' : '')}
            >
              <LogOut size={15} />
              {!displayCollapsed && t('topbar.logout', 'Log out')}
            </button>
            <LangSwitcher collapsed={displayCollapsed} />
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden w-full">
        {/* Top bar */}
        <header className="hx-header bg-dark-surface border-b border-dark-border px-4 lg:px-6 h-14 flex items-center gap-3 lg:gap-4">
          {/* Mobile hamburger */}
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-1.5 -ml-1.5 text-t-secondary hover:text-white rounded-lg hover:bg-dark-surface2 transition-colors"
            aria-label="Open menu"
          >
            <Menu size={22} />
          </button>
          {/* Mobile logo/title */}
          <div className="lg:hidden flex items-center gap-2 min-w-0">
            {logoUrl ? (
              <img src={logoUrl} alt="Logo" className="h-7 max-w-[120px] object-contain" />
            ) : (
              <span className="font-semibold text-sm truncate">{vocab('Hotel Loyalty') ?? 'Hotel Loyalty'}</span>
            )}
          </div>
          <div className="flex-1" />

          {/* Brand switcher — auto-hides when org has only one brand */}
          <BrandSwitcher />

          {/* Live indicator */}
          <div className="flex items-center gap-1.5 text-xs text-t-secondary">
            <Radio size={12} className={connected ? 'text-green-400' : 'text-red-400'} />
            <span className={connected ? 'text-green-400' : 'text-red-400'}>{connected ? 'Live' : 'Offline'}</span>
          </div>

          {/* Notification bell */}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => { setShowNotifPanel(p => !p); setSeenCount(events.length) }}
              className="relative p-1.5 text-t-secondary hover:text-white rounded-lg hover:bg-dark-surface2 transition-colors"
            >
              <Bell size={18} />
              {unseenCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 flex items-center justify-center bg-red-500 text-on-fill text-[10px] font-bold rounded-full px-1">
                  {unseenCount > 9 ? '9+' : unseenCount}
                </span>
              )}
            </button>

            {showNotifPanel && (
              <div className="absolute right-0 top-10 w-80 bg-dark-surface border border-dark-border rounded-xl shadow-2xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-dark-border flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Live Activity</h3>
                  <span className="text-[10px] text-t-muted">{events.length} events</span>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-dark-border/50">
                  {events.length === 0 ? (
                    <p className="text-center text-t-muted text-xs py-8">No recent events</p>
                  ) : events.map((evt, i) => (
                    <div key={i} className="px-4 py-2.5 hover:bg-dark-surface2 transition-colors">
                      <div className="flex items-start gap-2">
                        <span className="text-sm shrink-0 mt-0.5">
                          {evt.type === 'arrival' ? '\ud83d\udecf' : evt.type === 'departure' ? '\ud83d\udecf' : evt.type === 'inquiry' ? '\ud83d\udce9' : evt.type === 'points' ? '\u2b50' : evt.type === 'member' ? '\ud83d\udc64' : '\ud83c\udfe8'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-white truncate">{evt.title}</p>
                          {evt.body && <p className="text-[11px] text-t-secondary truncate">{evt.body}</p>}
                        </div>
                        <span className="text-[10px] text-t-muted shrink-0 whitespace-nowrap">
                          {new Date(evt.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Subscription wall — locks out access when trial expires */}
        <SubscriptionWall />

        {/* Trial-near-expiry warning banner */}
        <TrialExpiryBanner />

        {/* Paid-plan card-failed grace-period banner. Shown when
            Stripe says the most recent payment failed and we're
            inside the 3-day grace window before lockout. */}
        {/* Phase 4 — sub-domain mismatch banner. Self-suppresses
            when the host doesn't map to an industry (umbrella host
            or unmapped staging), when the org has never explicitly
            picked an industry (silent backfills don't get prompted),
            and when the user dismissed it earlier in the session.
            Mounted INSIDE the Layout so it only shows on
            authenticated routes — the login / register / reset views
            don't have access to user.industry yet anyway. */}
        <IndustryMismatchBanner />
        <PastDueGraceBanner />

        {/* Page content. Skipped entirely when the wall is showing so
            that no background queries fire for a tenant whose trial has
            ended. This is intentional — without this gate, every page's
            React Query hooks kept polling endpoints that all return
            403, generating log spam and a flicker of broken UI behind
            the wall. */}
        <main className="flex-1 overflow-y-auto mobile-safe-bottom">
          {/* Pricing v3 grace-window notice — auto-hides after the
              2026-06-22 sunset, dismissable, only renders for
              Starter customers. */}
          {!blockForSub && <GraceWindowBanner />}
          <div className="p-4 lg:p-6">
            {/* Render gate flipped from "block when known bad" to "allow
                when known good". The old logic let children mount during
                the LOADING window before useSubscription resolved — every
                page fired its admin queries, all 403'd for expired-trial
                users, console flooded. allowRender requires us to KNOW the
                sub is good (or be on /billing / /login / super_admin)
                before mounting children. Brief blank-screen during initial
                /v1/auth/subscription fetch (one round-trip, ~50ms after
                first warm cache) but no 403 storm. */}
            {allowRenderContent ? <VisibleMenuContext.Provider value={visibleGroups as VisibleNavGroup[]}>{children}</VisibleMenuContext.Provider> : null}
          </div>
        </main>
      </div>

      {/* Mobile bottom nav — 5 most-used destinations */}
      <MobileBottomNav
        pathname={location.pathname}
        chatUnread={chatUnread}
        hasProduct={hasProduct}
        onOpenDrawer={() => setMobileOpen(true)}
      />

      {/* Cmd+K global search — mounted once, listens for the shortcut. */}
      <GlobalSearch />

      {/* Plan-gate upgrade prompt — listens to `feature:locked` events
          (api.ts interceptor + sidebar lock click) and renders a
          conversion-friendly modal in lieu of a transient toast. */}
      <UpgradeFeatureModal />
    </div>
  )
}

function MobileBottomNav({
  pathname,
  chatUnread,
  hasProduct,
  onOpenDrawer,
}: {
  pathname: string
  chatUnread: number
  hasProduct: (p: string) => boolean
  onOpenDrawer: () => void
}) {
  const hasBooking = hasProduct('booking')
  const hasChat = hasProduct('chat')

  const isActive = (path: string, startsWith = true) =>
    path === '/' ? pathname === '/' : (startsWith ? pathname.startsWith(path) : pathname === path)

  return (
    <nav className="mobile-bottom-nav lg:hidden" aria-label="Primary">
      <Link to="/" className={clsx(isActive('/', false) && 'active')}>
        <LayoutDashboard size={20} />
        <span>Home</span>
      </Link>
      <Link to="/members" className={clsx(isActive('/members') && 'active')}>
        <Users size={20} />
        <span>Members</span>
      </Link>
      {hasBooking && (
        <Link
          to="/bookings"
          className={clsx(
            (pathname.startsWith('/bookings') || pathname.startsWith('/service-bookings') || pathname === '/calendar') && 'active'
          )}
        >
          <BedDouble size={20} />
          <span>Bookings</span>
        </Link>
      )}
      {hasChat && (
        <Link to="/engagement" className={clsx('relative', (pathname.startsWith('/engagement') || pathname.startsWith('/chat-inbox') || pathname === '/inbox' || pathname.startsWith('/visitors')) && 'active')}>
          <Inbox size={20} />
          <span>Inbox</span>
          {chatUnread > 0 && (
            <span className="absolute top-1.5 right-[calc(50%-14px)] bg-red-500 text-on-fill text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center">
              {chatUnread > 9 ? '9+' : chatUnread}
            </span>
          )}
        </Link>
      )}
      <button type="button" onClick={onOpenDrawer}>
        <MoreHorizontal size={20} />
        <span>More</span>
      </button>
    </nav>
  )
}

function SidebarPlanBadge({ collapsed }: { collapsed: boolean }) {
  const { data, status, isLoading } = useSubscription()

  if (!data || status === 'LOCAL' || status === 'LOADING' || isLoading) return null

  const trialEnd = data.trialEnd ? new Date(data.trialEnd) : null
  const daysLeft = trialEnd ? Math.max(0, Math.ceil((trialEnd.getTime() - Date.now()) / 86400000)) : null
  const planName = data.plan?.name ?? 'Free'

  if (collapsed) {
    return (
      <div className="border-t border-dark-border px-2 py-2 flex justify-center" title={`${planName} plan${status === 'TRIALING' && daysLeft !== null ? ` — ${daysLeft}d trial` : ''}`}>
        <div className={clsx(
          'w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold',
          status === 'TRIALING' ? 'bg-primary-500/20 text-primary-300' : status === 'ACTIVE' ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'
        )}>
          {planName.charAt(0)}
        </div>
      </div>
    )
  }

  return (
    <div className="border-t border-dark-border px-3 py-2.5">
      <Link
        to="/billing"
        className="block px-2.5 py-2 rounded-lg bg-dark-surface2 hover:bg-dark-surface3 transition-colors group"
      >
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles size={11} className={clsx('shrink-0',
              status === 'TRIALING' ? 'text-primary-400' :
              status === 'ACTIVE' ? 'text-green-400' :
              'text-red-400'
            )} />
            <span className="text-[11px] font-semibold text-white truncate">{planName} plan</span>
          </div>
          <span className={clsx('text-[9px] px-1.5 py-0.5 rounded-sm font-bold uppercase tracking-wider shrink-0',
            status === 'TRIALING' ? 'bg-primary-500/20 text-primary-300' :
            status === 'ACTIVE' ? 'bg-green-500/20 text-green-300' :
            'bg-red-500/20 text-red-300'
          )}>
            {status === 'TRIALING' ? 'Trial' : status === 'ACTIVE' ? 'Active' : status.startsWith('PAST_DUE') || status === 'UNPAID' ? 'Payment due' : status === 'PAUSED' ? 'Paused' : 'Ended'}
          </span>
        </div>
        {status === 'TRIALING' && daysLeft !== null && (
          <p className="text-[10px] text-t-secondary">{daysLeft} day{daysLeft === 1 ? '' : 's'} left &middot; <span className="text-primary-400 group-hover:text-primary-300">Upgrade &rarr;</span></p>
        )}
        {status === 'ACTIVE' && data.periodEnd && (
          <p className="text-[10px] text-t-secondary">{data.cancelAtPeriodEnd ? 'Ends' : data.cancelAtPeriodEnd === false ? 'Renews' : 'Period ends'} {new Date(data.periodEnd).toLocaleDateString()}</p>
        )}
        {(status === 'EXPIRED' || !data.active) && (
          <p className="text-[10px] text-red-400">Renew to restore access</p>
        )}
      </Link>
    </div>
  )
}

/**
 * Slim banner pinned under the top header that shows up while the trial is
 * still active but ≤3 days from expiry. Gives users a clear runway to upgrade
 * before the SubscriptionWall locks them out. Hidden on /billing so the page
 * isn't double-prompting.
 */
function TrialExpiryBanner() {
  const { data, status } = useSubscription()
  const location = useLocation()
  const trialEnd = data?.trialEnd ? new Date(data.trialEnd) : null

  if (status !== 'TRIALING' || !trialEnd || data?.providerLinked || data?.cancelAtPeriodEnd) return null
  if (location.pathname === '/billing') return null

  const msLeft = trialEnd.getTime() - Date.now()
  const daysLeft = Math.ceil(msLeft / 86400000)
  if (daysLeft > 3) return null  // only flag the last 3 days

  const tone = daysLeft <= 1
    ? { bg: 'bg-red-500/15', border: 'border-red-500/30', text: 'text-red-300', accent: 'text-red-400' }
    : { bg: 'bg-amber-500/15', border: 'border-amber-500/30', text: 'text-amber-300', accent: 'text-amber-400' }

  const label = daysLeft <= 0 ? 'Trial expires today'
    : daysLeft === 1 ? 'Trial expires tomorrow'
    : `Trial expires in ${daysLeft} days`

  return (
    <div className={`${tone.bg} border-b ${tone.border} px-4 lg:px-6 py-2`}>
      <div className="flex items-center gap-3 text-sm">
        <AlertTriangle size={16} className={tone.accent} />
        <span className={tone.text}>{label} — <strong>subscribe now</strong> to keep access.</span>
        <Link
          to="/billing"
          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold px-3 py-1 rounded-md bg-white/10 hover:bg-white/15 text-white transition-colors"
        >
          <CreditCard size={12} />
          Upgrade
        </Link>
      </div>
    </div>
  )
}

/**
 * Banner shown when Stripe has set the subscription to PAST_DUE
 * (most recent charge failed) but we're still inside the 3-day grace
 * window before our middleware will start blocking. Critical UX —
 * pre-fix a failed charge instantly 403'd everything including
 * /billing itself, locking the customer out of the very page they
 * needed to fix their card.
 */
function PastDueGraceBanner() {
  const { status, graceDaysLeft } = useSubscription()
  const location = useLocation()
  if (status !== 'PAST_DUE_GRACE') return null
  if (location.pathname === '/billing') return null

  const tone = (graceDaysLeft ?? 3) <= 1
    ? { bg: 'bg-red-500/15', border: 'border-red-500/30', text: 'text-red-300', accent: 'text-red-400' }
    : { bg: 'bg-amber-500/15', border: 'border-amber-500/30', text: 'text-amber-300', accent: 'text-amber-400' }

  const label = (graceDaysLeft ?? 0) <= 0 ? 'Final notice — payment failed'
    : (graceDaysLeft === 1) ? 'Payment failed — 1 day to update'
    : `Payment failed — ${graceDaysLeft} days to update`

  return (
    <div className={`${tone.bg} border-b ${tone.border} px-4 lg:px-6 py-2`}>
      <div className="flex items-center gap-3 text-sm">
        <AlertTriangle size={16} className={tone.accent} />
        <span className={tone.text}>{label}. <strong>Update your card</strong> to keep access.</span>
        <Link
          to="/billing"
          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold px-3 py-1 rounded-md bg-white/10 hover:bg-white/15 text-white transition-colors"
        >
          <CreditCard size={12} />
          Update payment
        </Link>
      </div>
    </div>
  )
}

function SubscriptionWall() {
  const { data, status, isLoading } = useSubscription()
  const { staff } = useAuthStore()
  const location = useLocation()

  // Don't render while loading
  if (isLoading || status === 'LOADING') return null

  // No wall for active/trialing subscriptions
  if (status === 'ACTIVE' || status === 'TRIALING' || status === 'PAST_DUE_GRACE' || status === 'LOCAL') return null

  // Always allow access to billing page
  if (location.pathname === '/billing') return null

  // Task 10b: same exemption as /billing, same reason — this full-screen
  // overlay would otherwise sit on top of LandingPages.tsx's own reduced
  // teardown screen for exactly the tenant routes/api.php's `unpublish`/
  // `status` carve-out exists to serve. LandingPages.tsx makes its own
  // entitled/teardown/redirect decision once past this gate.
  if (location.pathname.startsWith('/landing-pages')) return null

  // Super admin bypass
  if (staff?.role === 'super_admin') return null

  const canceled = status === 'CANCELED'
  const recovering = status === 'PAST_DUE' || status === 'UNPAID' || status === 'PAUSED'
  const isExpired = status === 'EXPIRED'
  const trialAlreadyUsed = !!data?.trialAlreadyUsed
  // Strict admin = super_admin (already returned above) or manager.
  // Used to decide whether to surface the "you might not have
  // permission" helper text below the CTA. We always show the CTA
  // regardless — see the JSX below for why.
  const isAdmin = staff?.role === 'manager'

  return (
    <div className="fixed inset-0 bg-dark-bg/95 backdrop-blur-xs z-40 flex flex-col items-center justify-center p-4">
      <div className="flex flex-col items-center text-center max-w-2xl gap-6">
        {/* Lock Icon */}
        <div className="w-20 h-20 rounded-2xl bg-orange-500/20 flex items-center justify-center">
          <AlertTriangle size={40} className="text-orange-400" />
        </div>

        {/* Heading */}
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">
            {canceled ? 'Your subscription has ended'
              : recovering ? 'Review your subscription'
              : isExpired ? 'Your trial has ended'
              : trialAlreadyUsed ? 'Free trial already used'
              : 'Subscription required'}
          </h1>
          <p className="text-gray-300 text-base">
            {canceled ? 'Open billing to restart your subscription and restore access.'
              : recovering ? 'Open billing to review your subscription and update your payment method.'
              : isExpired
              ? 'Your free trial has expired. Subscribe to restore access to all features.'
              : trialAlreadyUsed
              ? 'You\'ve already used your free trial. Pick a plan below to continue using the platform — switching plans does not restart the trial.'
              : 'Choose a plan to activate your workspace and start using the platform.'}
          </p>
        </div>

        {/* CTA is always shown. The SaaS→loyalty role mapping
            (OWNER→super_admin, ADMIN→manager, else→receptionist) can
            mis-classify trial creators whose JWT doesn't tag them as
            OWNER, stranding the actual workspace owner on a "contact
            admin" dead-end where there IS no other admin. /billing
            does its own permission check, so this is a safe escape
            hatch for everyone:
              - Real admin → goes to /billing, completes Checkout
              - Real staff → goes to /billing, sees a read-only view
                with the "ask your admin" message
            Non-admin roles also see the soft hint here so they're not
            surprised when /billing shows them limited controls. */}
        <Link
          to="/billing"
          className="inline-flex items-center gap-2 px-6 py-3 bg-primary-500 hover:bg-primary-400 text-on-primary font-semibold rounded-lg transition-colors shadow-lg shadow-primary-500/30"
        >
          <CreditCard size={16} />
          Go to Billing
          <ChevronRight size={16} />
        </Link>
        {isAdmin ? (
          <p className="text-xs text-gray-500">Choose a plan and reactivate your workspace in under a minute.</p>
        ) : (
          <p className="text-xs text-gray-500 max-w-md">
            If you're the workspace owner, you can renew above. Otherwise the person who set up this workspace will need to manage the subscription.
          </p>
        )}

        <Link to="/account/connections" className="rounded-sm text-sm text-gray-300 underline underline-offset-4 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-400">
          Manage connected apps
        </Link>

        {/* Logout button */}
        <button
          onClick={() => { void logoutAndRedirect() }}
          className="text-sm text-gray-400 hover:text-gray-200 transition-colors mt-2"
        >
          Or sign out
        </button>
      </div>
    </div>
  )
}

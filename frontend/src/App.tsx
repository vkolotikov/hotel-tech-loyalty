import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'react-hot-toast'
import { queryClient } from './lib/queryClient'
import { useAuthStore } from './stores/authStore'
import { APP_BASE, api } from './lib/api'
import { Layout, canAccess } from './components/Layout'
import type { NavGate } from './components/Layout'
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary'
import { useTheme } from './hooks/useTheme'
import { useSubscription } from './hooks/useSubscription'
import { gateDecision } from './lib/gateDecision'
import { fullAdminRedirect } from './appointments/lib/landing'
import { fullAdminLogin } from './workspace/lib/landing'

// Eager: Login (entry point) + Dashboard (most visited) + Setup (first-run)
import { Login } from './pages/Login'
import { SIGNUP_PRODUCTS } from './pages/productSignup'
import { Activate } from './pages/Activate'
import { Dashboard } from './pages/Dashboard'
import { Setup } from './pages/Setup'

// Lazy-loaded pages. The Members & Loyalty area (Members, Referrals,
// Rewards, Segments, EarnRateEvents, EmailCampaigns, MemberDuplicates,
// Offers, Benefits, Tiers) is now loaded INSIDE the hub components
// at pages/hubs/* — see MembersHub / ProgramHub / RewardsHub /
// CampaignsHub. The hub wrappers do their own lazy-load.
// Member portal. One lazy chunk so a staff session never downloads it;
// join and claim are public entry points and stay outside its guard.
const PortalRoutes = lazy(() => import('./portal/PortalApp').then(m => ({ default: m.PortalApp })))
const PortalJoin   = lazy(() => import('./portal/pages/Join').then(m => ({ default: m.Join })))
const PortalClaim  = lazy(() => import('./portal/pages/Claim').then(m => ({ default: m.Claim })))
// Appointments workspace. One lazy chunk, its own shell: downloaded only by
// someone who opens /appointments (the server refuses its API to an
// organisation that was switched off).
const AppointmentsRoutes = lazy(() => import('./appointments/AppointmentsApp').then(m => ({ default: m.AppointmentsApp })))
// HexaTech Content (spec 2026-10-14): one lazy chunk and its own shell, like Appointments.
const ContentRoutes = lazy(() => import('./content/ContentApp').then(m => ({ default: m.ContentApp })))
// HexaTech Loyalty (spec 2026-10-21): the loyalty programme as a fourth shell, the same way.
const LoyaltyRoutes = lazy(() => import('./loyalty/LoyaltyApp').then(m => ({ default: m.LoyaltyApp })))
// HexaTech CRM (2026-11-07): the AI chat widget, the inbox and the CRM as one workspace, the same way.
const CrmRoutes = lazy(() => import('./crm/CrmApp').then(m => ({ default: m.CrmApp })))
// HexaTech Time Planner (2026-11-09): the staff Planner with AI planning as a workspace, the same way.
const TimeRoutes = lazy(() => import('./time/TimeApp').then(m => ({ default: m.TimeApp })))
const WalletConfig = lazy(() => import('./pages/WalletConfig').then(m => ({ default: m.WalletConfig })))

// Consolidated 4-hub pages. The legacy paths below redirect into
// these via ?tab=… params so deep links / bookmarks survive.
const MembersHub   = lazy(() => import('./pages/hubs/MembersHub').then(m => ({ default: m.MembersHub })))
const ProgramHub   = lazy(() => import('./pages/hubs/ProgramHub').then(m => ({ default: m.ProgramHub })))
const RewardsHub   = lazy(() => import('./pages/hubs/RewardsHub').then(m => ({ default: m.RewardsHub })))
const CampaignsHub = lazy(() => import('./pages/hubs/CampaignsHub').then(m => ({ default: m.CampaignsHub })))
const MemberDetail = lazy(() => import('./pages/MemberDetail').then(m => ({ default: m.MemberDetail })))
const Scan = lazy(() => import('./pages/Scan').then(m => ({ default: m.Scan })))
const Analytics = lazy(() => import('./pages/Analytics').then(m => ({ default: m.Analytics })))
const AiInsights = lazy(() => import('./pages/AiInsights').then(m => ({ default: m.AiInsights })))
const ChatbotSetup = lazy(() => import('./pages/ChatbotSetup').then(m => ({ default: m.ChatbotSetup })))
const LandingPages = lazy(() => import('./pages/LandingPages').then(m => ({ default: m.LandingPages })))
const ChatInbox = lazy(() => import('./pages/ChatInbox').then(m => ({ default: m.ChatInbox })))
const Visitors = lazy(() => import('./pages/Visitors').then(m => ({ default: m.Visitors })))
const Engagement = lazy(() => import('./pages/Engagement').then(m => ({ default: m.Engagement })))
const EngagementLive = lazy(() => import('./pages/EngagementLive').then(m => ({ default: m.EngagementLive })))
const InquiryDetail = lazy(() => import('./pages/InquiryDetail').then(m => ({ default: m.InquiryDetail })))
// Notifications / Reviews / EmailTemplates list pages live inside
// MarketingHub now (lazy-imported there). Only the detail leaves
// remain referenced from App.tsx so deep-links from emails and
// external tools still render the detail view directly.
const CampaignDetail = lazy(() => import('./pages/CampaignDetail').then(m => ({ default: m.CampaignDetail })))
const ReviewFormBuilder = lazy(() => import('./pages/ReviewFormBuilder').then(m => ({ default: m.ReviewFormBuilder })))
const ReviewDetail = lazy(() => import('./pages/ReviewDetail').then(m => ({ default: m.ReviewDetail })))
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })))
const AccountConnections = lazy(() => import('./pages/AccountConnections').then(m => ({ default: m.AccountConnections })))
const AccountProducts = lazy(() => import('./pages/AccountProducts.tsx').then(m => ({ default: m.AccountProducts })))
const Tools = lazy(() => import('./pages/Tools').then(m => ({ default: m.Tools })))
const AccountTeam = lazy(() => import('./pages/AccountTeam.tsx').then(m => ({ default: m.AccountTeam })))
const Properties = lazy(() => import('./pages/Properties').then(m => ({ default: m.Properties })))
const Brands = lazy(() => import('./pages/Brands').then(m => ({ default: m.Brands })))
const GuestDetail = lazy(() => import('./pages/GuestDetail').then(m => ({ default: m.GuestDetail })))
// CRM is consolidated into 3 hubs: Leads / Deals / Marketing. The
// hubs lazy-import their child pages (Customers, Companies,
// Inquiries, Deals, LeadForms, Notifications, EmailTemplates,
// Reviews) so each tab is code-split.
//
// Old hubs (ContactsHub / PipelineHub) are no longer routed —
// /contacts and /pipeline Navigate to the new hubs. The files
// stay in the repo to be deleted in a follow-up cleanup.
const LeadsHub     = lazy(() => import('./pages/hubs/LeadsHub').then(m => ({ default: m.LeadsHub })))
const DealsHub     = lazy(() => import('./pages/hubs/DealsHub').then(m => ({ default: m.DealsHub })))
const MarketingHub = lazy(() => import('./pages/hubs/MarketingHub').then(m => ({ default: m.MarketingHub })))
const Planner = lazy(() => import('./pages/Planner').then(m => ({ default: m.Planner })))
const Venues = lazy(() => import('./pages/Venues').then(m => ({ default: m.Venues })))
const Billing = lazy(() => import('./pages/Billing').then(m => ({ default: m.Billing })))
const AuditLog = lazy(() => import('./pages/AuditLog').then(m => ({ default: m.AuditLog })))
const SystemStatus = lazy(() => import('./pages/operations/SystemStatus'))
const Bookings = lazy(() => import('./pages/Bookings').then(m => ({ default: m.Bookings })))
const BookingDetail = lazy(() => import('./pages/BookingDetail').then(m => ({ default: m.BookingDetail })))
const BookingCalendar = lazy(() => import('./pages/BookingCalendar').then(m => ({ default: m.BookingCalendar })))
const BookingPayments = lazy(() => import('./pages/BookingPayments').then(m => ({ default: m.BookingPayments })))
const BookingSubmissions = lazy(() => import('./pages/BookingSubmissions').then(m => ({ default: m.BookingSubmissions })))
const BookingRooms = lazy(() => import('./pages/BookingRooms'))
const BookingExtras = lazy(() => import('./pages/BookingExtras'))
const BookingPromotions = lazy(() => import('./pages/BookingPromotions'))
const Services = lazy(() => import('./pages/Services'))
const ServiceMasters = lazy(() => import('./pages/ServiceMasters'))
const ServiceExtras = lazy(() => import('./pages/ServiceExtras'))
const ServiceBookings = lazy(() => import('./pages/ServiceBookings'))
const ServiceBookingCalendar = lazy(() => import('./pages/ServiceBookingCalendar'))
const CalendarUnified = lazy(() => import('./pages/CalendarUnified'))
const AiChat = lazy(() => import('./components/AiChat'))

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

function ThemeLoader() {
  useTheme()
  return null
}

/**
 * Floating admin AI button, gated on auth state. Anonymous visitors
 * on /login / /register / /forgot-password / /reset-password should
 * NEVER see the admin chatbot — it serves logged-in staff and has
 * no useful context for an unauthenticated visitor. Reads `token`
 * from the auth store so it appears the instant the user logs in
 * (no page reload required) and disappears on logout.
 *
 * The `hidden md:block` wrapper carries the existing desktop-only
 * rule. AiChat is heavy + bundled lazily, so we also skip the
 * Suspense boundary entirely when token is null — no chunk fetch
 * until it's actually needed.
 */
function AuthedFloatingAiChat() {
  const { token, user } = useAuthStore()
  const { hasFeature } = useSubscription()
  const { pathname } = useLocation()
  // A workspace is a focused product: the full admin's copilot stays out. So does the public list of tools.
  if (/^\/(appointments|content|loyalty|crm|time|tools)(\/|$)/.test(pathname)) return null
  if (!token) return null
  // Never in the member portal. This is the staff CRM copilot with 35+
  // admin tools behind it; a loyalty member has no business seeing the
  // launcher, and every call it makes would 403 anyway.
  if (user?.user_type === 'member') return null
  // Plan gate: the admin AI is the Anthropic Claude / 35+ CRM tools
  // copilot — Enterprise-only on the pricing v2 surface. Hiding the
  // floating launcher entirely on Starter/Growth is cleaner than
  // greying it out (greying a floating action button reads as
  // "broken UI" not "upgrade opportunity"). The sidebar handles the
  // discoverability + upgrade-prompt path for the other two gated
  // features (Planner / Brands).
  if (!hasFeature('admin_ai')) return null
  return (
    <div className="hidden md:block">
      <Suspense fallback={null}><AiChat /></Suspense>
    </div>
  )
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuthStore()
  const [setupDone, setSetupDone] = useState<boolean | null>(null)
  // `?rerun_setup=1` forces the wizard to show again even for an
  // already-initialised org. Set by the "Re-run setup wizard" button
  // in Settings → Menu. Cleared from the URL after onComplete().
  const forceRerun = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('rerun_setup')
  // An organisation on modules has no full admin: its staff go to their workspace (from Billing, to Plan & products)
  // before anything here asks the server.
  const { pathname } = useLocation()
  const toWorkspace = fullAdminRedirect(user, pathname)

  useEffect(() => {
    if (!token || user?.user_type !== 'staff' || toWorkspace) {
      setSetupDone(true) // members and appointments-only staff skip the setup check
      return
    }
    if (forceRerun) { setSetupDone(false); return }
    api.get('/v1/admin/setup/status')
      .then(r => setSetupDone(r.data.setup_complete))
      .catch(() => setSetupDone(true)) // fail open
  }, [token, user, forceRerun, toWorkspace])

  if (!token) return <Navigate to={fullAdminLogin(pathname)} replace />
  // A member who reaches an admin URL belongs in the portal, not on a
  // page whose every API call will 403.
  if (user?.user_type === 'member') return <Navigate to="/portal" replace />
  if (toWorkspace) return <Navigate to={toWorkspace} replace />
  if (setupDone === null) return <PageLoader />
  if (!setupDone) return <Setup onComplete={() => {
    // Strip the rerun flag so the wizard doesn't open again on the
    // next reload after the user just finished it.
    if (forceRerun && typeof window !== 'undefined') {
      const u = new URL(window.location.href); u.searchParams.delete('rerun_setup')
      window.history.replaceState({}, '', u.toString())
    }
    setSetupDone(true)
  }} />
  return <Layout>{children}</Layout>
}

function GatedRoute({ gate, product, feature, children }: { gate?: NavGate; product?: string; feature?: string; children: React.ReactNode }) {
  const { staff } = useAuthStore()
  const { hasProduct, hasFeature, isLoading } = useSubscription()
  // Decision logic lives in lib/gateDecision.ts (pure, unit-tested) —
  // see its doc comment for the loading-race bug this guards against.
  // Short version: hasFeature/hasProduct both default to "not entitled"
  // while useSubscription is still loading (true on the FIRST render of
  // a hard navigation/bookmark/refresh), so evaluating them right away
  // used to bounce a still-unresolved gate straight to "/" before the
  // real /v1/auth/subscription answer ever arrived. 'wait' shows the
  // loader instead of either rendering the gated content early (would
  // fail OPEN) or redirecting on a default we don't actually know yet.
  const decision = gateDecision({
    gate, product, feature,
    canAccessGate: gate ? canAccess(gate, staff) : true,
    isLoading,
    hasProductResult: product ? hasProduct(product) : true,
    hasFeatureResult: feature ? hasFeature(feature) : true,
  })
  if (decision === 'redirect') return <Navigate to="/" replace />
  if (decision === 'wait') return <PageLoader />
  return <>{children}</>
}

function LazyRoute({ children, gate, product, feature }: { children: React.ReactNode; gate?: NavGate; product?: string; feature?: string }) {
  // ChunkErrorBoundary wraps Suspense so a stale-chunk fetch
  // failure (user has the dashboard open during a deploy, clicks
  // a route with a hashed JS chunk that no longer exists) triggers
  // an auto-reload instead of leaving them on a blank screen with
  // a changed URL. Was the cause of the intermittent "View button
  // doesn't open the page" report on /bookings.
  return (
    <ProtectedRoute>
      <GatedRoute gate={gate} product={product} feature={feature}>
        <ChunkErrorBoundary>
          <Suspense fallback={<PageLoader />}>{children}</Suspense>
        </ChunkErrorBoundary>
      </GatedRoute>
    </ProtectedRoute>
  )
}

/**
 * Same auth + product + feature gates as LazyRoute, but renders WITHOUT
 * the admin Layout (sidebar / header chrome). Used by the live-wall
 * fullscreen view that's designed for back-office monitors — no nav
 * chrome to steal pixels from the live data.
 */
function FullscreenRoute({ children, gate, product, feature }: { children: React.ReactNode; gate?: NavGate; product?: string; feature?: string }) {
  const { token, user } = useAuthStore()
  if (!token) return <Navigate to="/login" replace />
  const toWorkspace = fullAdminRedirect(user)
  if (toWorkspace) return <Navigate to={toWorkspace} replace />
  return (
    <GatedRoute gate={gate} product={product} feature={feature}>
      <ChunkErrorBoundary>
        <Suspense fallback={<PageLoader />}>{children}</Suspense>
      </ChunkErrorBoundary>
    </GatedRoute>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeLoader />
      <BrowserRouter basename={APP_BASE || undefined}>
        <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* The five tools sold on their own, on one public page: each one's price, packages, trial and sign-in (owner 2026-12-04). */}
          <Route path="/tools" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><Tools /></Suspense></ChunkErrorBoundary>} />
          <Route path="/account/connections" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><AccountConnections /></Suspense></ChunkErrorBoundary>} />
          {/* Plan & products: an organisation on modules sees what it holds, adds a product, pays (owner 2026-11-02). */}
          <Route path="/account/products" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><AccountProducts /></Suspense></ChunkErrorBoundary>} />
          {/* Team: an organisation on modules invites and switches off its staff here (it has no full admin). */}
          <Route path="/account/team" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><AccountTeam /></Suspense></ChunkErrorBoundary>} />

          {/* HexaTech Loyalty's and HexaTech Content's own sign-in and sign-up pages (owner 2026-11-02). More specific
              than the workspaces' /loyalty/* and /content/*, so the router picks them first. */}
          {SIGNUP_PRODUCTS.flatMap(product => (['login', 'register', 'forgot-password', 'reset-password'] as const).map(view => (
            <Route key={`${product}-${view}`} path={`/${product}/${view}`} element={<Login product={product} />} />
          )))}

          {/* Public member entry points. Outside the portal guard: nobody
              signing up or claiming an account has a session yet. */}
          <Route path="/portal/join"  element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><PortalJoin /></Suspense></ChunkErrorBoundary>} />
          <Route path="/portal/claim" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><PortalClaim /></Suspense></ChunkErrorBoundary>} />

          {/* Member portal — same login, different app. */}
          <Route path="/portal/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><PortalRoutes /></Suspense></ChunkErrorBoundary>} />

          {/* Appointments workspace — same login, a second staff shell. */}
          <Route path="/appointments/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><AppointmentsRoutes /></Suspense></ChunkErrorBoundary>} />
          {/* HexaTech Content — same login, a third staff shell. */}
          <Route path="/content/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><ContentRoutes /></Suspense></ChunkErrorBoundary>} />
          {/* HexaTech Loyalty — same login, a fourth staff shell. */}
          <Route path="/loyalty/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><LoyaltyRoutes /></Suspense></ChunkErrorBoundary>} />
          {/* HexaTech CRM — same login, a fifth staff shell. */}
          <Route path="/crm/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><CrmRoutes /></Suspense></ChunkErrorBoundary>} />
          {/* HexaTech Time Planner — same login, a sixth staff shell. */}
          <Route path="/time/*" element={<ChunkErrorBoundary><Suspense fallback={<PageLoader />}><TimeRoutes /></Suspense></ChunkErrorBoundary>} />

          <Route path="/register" element={<Login />} />
          <Route path="/forgot-password" element={<Login />} />
          <Route path="/reset-password" element={<Login />} />
          <Route path="/activate" element={<Activate />} />
          {/* LazyRoute like every other admin page: the same wrapper type keeps
              ProtectedRoute and the Layout mounted across Dashboard navigation. */}
          <Route path="/" element={<LazyRoute><Dashboard /></LazyRoute>} />
          <Route path="/scan" element={<LazyRoute><Scan /></LazyRoute>} />
          {/* ── Members & Loyalty: 4 consolidated hubs ─────────────────
              Each hub is a tab container. Legacy URLs (/tiers, /offers,
              /referrals, etc.) redirect with ?tab= so bookmarks land
              on the right tab. Member detail pages keep their own
              /members/:id route — the hub only handles list/duplicates/
              segments. */}
          <Route path="/members" element={<LazyRoute><MembersHub /></LazyRoute>} />
          <Route path="/members/:id" element={<LazyRoute><MemberDetail /></LazyRoute>} />
          <Route path="/program" element={<LazyRoute><ProgramHub /></LazyRoute>} />
          <Route path="/rewards" element={<LazyRoute><RewardsHub /></LazyRoute>} />
          <Route path="/campaigns" element={<LazyRoute feature="campaigns"><CampaignsHub /></LazyRoute>} />

          {/* Legacy redirects — preserve deep links to the now-tab pages */}
          <Route path="/members/duplicates" element={<Navigate to="/members?tab=duplicates" replace />} />
          <Route path="/segments"           element={<Navigate to="/members?tab=segments" replace />} />
          <Route path="/tiers"              element={<Navigate to="/program?tab=tiers" replace />} />
          <Route path="/benefits"           element={<Navigate to="/program?tab=benefits" replace />} />
          <Route path="/earn-rate-events"   element={<Navigate to="/program?tab=boost-events" replace />} />
          <Route path="/offers"             element={<Navigate to="/rewards?tab=offers" replace />} />
          <Route path="/referrals"          element={<Navigate to="/rewards?tab=referrals" replace />} />
          <Route path="/email-campaigns"    element={<Navigate to="/campaigns?tab=email" replace />} />

          {/* Wallet config — kept routable, removed from sidebar. Reached
              from a link in Settings (one-time setup, not daily-use). */}
          <Route path="/wallet-config" element={<LazyRoute gate="admin" product="loyalty" feature="wallet"><WalletConfig /></LazyRoute>} />
          {/* Analytics is plain charts/KPIs (no LLM) so we gate on the
              staff `can_view_analytics` flag only. Previously this route
              also required the `ai_insights` plan feature, which made
              GatedRoute redirect users on plans without AI back to /
              the moment they clicked Analytics — looking like a page
              refresh. AI Insights (/ai) keeps the feature gate because
              that page actually calls the LLM. */}
          <Route path="/analytics" element={<LazyRoute gate="can_view_analytics"><Analytics /></LazyRoute>} />
          <Route path="/ai" element={<LazyRoute gate="can_view_analytics" feature="ai_insights"><AiInsights /></LazyRoute>} />
          <Route path="/chatbot-setup" element={<LazyRoute gate="admin" product="chat" feature="chatbot"><ChatbotSetup /></LazyRoute>} />
          {/* Landing Page builder — Enterprise-only site builder for the
              tenant's own public marketing page. The host page itself
              decides wizard vs. editor vs. a reduced teardown-only screen;
              see pages/LandingPages.tsx.

              Task 10b: deliberately NO `product`/`feature` gate here —
              "admin" (role) only. routes/api.php keeps `unpublish` (and its
              read counterpart `status`) reachable with no entitlement and
              no live subscription, so a lapsed tenant with a PUBLISHED page
              can always take it down; a route-level product/feature gate
              bounced that exact tenant to "/" before they ever reached the
              component that could show them the Unpublish button at all.
              `LandingPages.tsx` now makes that entitlement decision itself,
              via `landingAccessDecision()` — the one place that can tell
              "nothing to tear down, redirect" apart from "something to
              tear down, show the reduced screen", a distinction this
              generic route gate has no way to make. An entitled tenant's
              render is unaffected: `landingAccessDecision` returns 'full'
              for them exactly when the old gate would have rendered this
              route at all. */}
          <Route path="/landing-pages" element={<LazyRoute gate="admin"><LandingPages /></LazyRoute>} />
          {/* Legacy chatbot routes — folded into the unified Chatbot Setup tabs. */}
          <Route path="/chatbot-config" element={<Navigate to="/chatbot-setup" replace />} />
          <Route path="/knowledge-base" element={<Navigate to="/chatbot-setup" replace />} />
          <Route path="/popup-rules" element={<Navigate to="/chatbot-setup" replace />} />
          <Route path="/training" element={<Navigate to="/chatbot-setup" replace />} />
          <Route path="/widget-builder" element={<Navigate to="/chatbot-setup" replace />} />
          {/* Direct routes still mounted for the embedded tab loader to import. */}
          <Route path="/chat-inbox" element={<LazyRoute gate="all" product="chat"><ChatInbox /></LazyRoute>} />
          {/* Engagement Hub — unified replacement for Inbox + Visitors. The
              old /chat-inbox and /visitors routes stay live so bookmarks
              keep working (decision #8 in ENGAGEMENT_HUB_PLAN.md). */}
          <Route path="/engagement" element={<LazyRoute gate="all" product="chat" feature="engagement"><Engagement /></LazyRoute>} />
          {/* Live wall renders fullscreen for back-office monitors — skips
              the Layout chrome via FullscreenRoute. */}
          <Route path="/engagement/live" element={<FullscreenRoute gate="all" product="chat" feature="engagement"><EngagementLive /></FullscreenRoute>} />
          <Route path="/inbox" element={<LazyRoute gate="all" product="chat"><Engagement /></LazyRoute>} />
          <Route path="/visitors" element={<LazyRoute gate="all" product="chat"><Engagement /></LazyRoute>} />
          {/* Legacy detail-page kept under explicit paths so links from old
              external tools / emails / CRM notes that still point to the
              full visitor or chat-inbox view continue to render. */}
          <Route path="/legacy/visitors" element={<LazyRoute gate="all" product="chat"><Visitors /></LazyRoute>} />
          {/* Detail routes for the marketing hub's child pages —
              kept as standalone leaves so links from emails / external
              tools still render the detail view directly. */}
          <Route path="/notifications/:id" element={<LazyRoute gate="admin" feature="push_notifications"><CampaignDetail /></LazyRoute>} />
          <Route path="/reviews/forms/:id" element={<LazyRoute gate="admin" feature="reviews"><ReviewFormBuilder /></LazyRoute>} />
          <Route path="/reviews/submissions/:id" element={<LazyRoute gate="admin" feature="reviews"><ReviewDetail /></LazyRoute>} />
          {/* /tiers, /benefits redirects live higher up (Members & Loyalty hubs) */}
          <Route path="/properties" element={<LazyRoute gate="admin"><Properties /></LazyRoute>} />
          <Route path="/brands" element={<LazyRoute gate="admin" feature="brands"><Brands /></LazyRoute>} />

          {/* Customer detail — leaf route, not a hub member. */}
          <Route path="/guests/:id" element={<LazyRoute><GuestDetail /></LazyRoute>} />

          {/* --- 3-hub CRM consolidation (Leads / Deals / Marketing) ---
              Each hub uses the grid-home + breadcrumb-leaf pattern.
              Old hubs (Contacts / Pipeline) and old standalone pages
              (Notifications, EmailTemplates, Reviews) redirect into
              the new hubs via ?tab= so bookmarks survive. */}

          {/* Leads hub */}
          <Route path="/leads" element={<LazyRoute><LeadsHub /></LazyRoute>} />
          <Route path="/contacts" element={<Navigate to="/leads?tab=customers" replace />} />
          <Route path="/customers" element={<Navigate to="/leads?tab=customers" replace />} />
          <Route path="/customers/duplicates" element={<Navigate to="/leads?tab=duplicates" replace />} />
          <Route path="/guests" element={<Navigate to="/leads?tab=customers" replace />} />
          <Route path="/guests/duplicates" element={<Navigate to="/leads?tab=duplicates" replace />} />
          <Route path="/corporate" element={<Navigate to="/leads?tab=companies" replace />} />
          <Route path="/pipeline" element={<Navigate to="/leads?tab=inquiries" replace />} />
          <Route path="/inquiries" element={<Navigate to="/leads?tab=inquiries" replace />} />
          <Route path="/inquiries/:id" element={<LazyRoute><InquiryDetail /></LazyRoute>} />
          <Route path="/lead-forms" element={<Navigate to="/leads?tab=lead-forms" replace />} />

          {/* Deals hub — was a /pipeline?tab=deals redirect; now its own
              hub with quick-filter tiles into the Deals list. */}
          <Route path="/deals" element={<LazyRoute><DealsHub /></LazyRoute>} />

          {/* Marketing hub */}
          <Route path="/marketing" element={<LazyRoute gate="admin"><MarketingHub /></LazyRoute>} />
          <Route path="/notifications" element={<Navigate to="/marketing?tab=campaigns" replace />} />
          <Route path="/email-templates" element={<Navigate to="/marketing?tab=email-templates" replace />} />
          <Route path="/reviews" element={<Navigate to="/marketing?tab=reviews" replace />} />

          {/* Tasks page removed — tasks live inside leads/deals now.
              Redirect any stray external bookmark back to the leads tab. */}
          <Route path="/tasks" element={<Navigate to="/leads?tab=inquiries" replace />} />
          {/* Reports moved into /analytics. Redirect preserves existing
              bookmarks + the "Pipeline deep-dive" link patterns. */}
          <Route path="/reports" element={<Navigate to="/analytics?tab=leads" replace />} />
          <Route path="/reservations" element={<Navigate to="/bookings" replace />} />
          <Route path="/planner" element={<LazyRoute feature="time_management"><Planner /></LazyRoute>} />
          <Route path="/venues" element={<LazyRoute gate="admin"><Venues /></LazyRoute>} />
          <Route path="/bookings" element={<LazyRoute product="booking"><Bookings /></LazyRoute>} />
          <Route path="/booking-rooms" element={<LazyRoute gate="admin" product="booking"><BookingRooms /></LazyRoute>} />
          <Route path="/booking-extras" element={<LazyRoute gate="admin" product="booking"><BookingExtras /></LazyRoute>} />
          <Route path="/booking-promotions" element={<LazyRoute gate="admin" product="booking"><BookingPromotions /></LazyRoute>} />
          <Route path="/calendar" element={<LazyRoute product="booking"><CalendarUnified /></LazyRoute>} />
          <Route path="/bookings/calendar" element={<LazyRoute product="booking"><BookingCalendar /></LazyRoute>} />
          <Route path="/bookings/payments" element={<LazyRoute product="booking"><BookingPayments /></LazyRoute>} />
          {/* Submissions log still routable from inside Bookings page header. */}
          <Route path="/bookings/submissions" element={<LazyRoute gate="admin" product="booking"><BookingSubmissions /></LazyRoute>} />
          <Route path="/bookings/:id" element={<LazyRoute product="booking"><BookingDetail /></LazyRoute>} />
          <Route path="/services"                  element={<LazyRoute gate="admin" product="booking"><Services /></LazyRoute>} />
          <Route path="/service-masters"           element={<LazyRoute gate="admin" product="booking"><ServiceMasters /></LazyRoute>} />
          <Route path="/service-extras"            element={<LazyRoute gate="admin" product="booking"><ServiceExtras /></LazyRoute>} />
          <Route path="/service-bookings"          element={<LazyRoute product="booking"><ServiceBookings /></LazyRoute>} />
          <Route path="/service-bookings/calendar" element={<LazyRoute product="booking"><ServiceBookingCalendar /></LazyRoute>} />
          <Route path="/billing" element={<LazyRoute gate="admin"><Billing /></LazyRoute>} />
          <Route path="/audit-log" element={<LazyRoute gate="admin"><AuditLog /></LazyRoute>} />
          <Route path="/system-status" element={<LazyRoute gate="admin"><SystemStatus /></LazyRoute>} />
          <Route path="/settings" element={<LazyRoute gate="admin"><Settings /></LazyRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {/* AiChat is the floating admin AI button. Hidden on mobile —
            the mobile backend app has its own UI primitives + lower-
            powered devices, and the admin AI is a desktop-shift tool.
            Also hidden on the public auth views (login / register /
            forgot / reset) — those screens serve unauthenticated
            visitors and the admin chatbot has no useful context for
            them. Gated via AuthedFloatingAiChat below. */}
        <AuthedFloatingAiChat />
      </BrowserRouter>
    </QueryClientProvider>
  )
}

import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { storedSessionToken } from '../lib/authSession'

export interface SubscriptionData {
  active: boolean
  isSuperAdmin?: boolean
  status: string
  plan?: { name: string; slug: string } | null
  trialEnd?: string | null
  trialStartedAt?: string | null
  trialAlreadyUsed?: boolean
  periodEnd?: string | null
  billingInterval?: 'MONTHLY' | 'YEARLY' | null
  cancelAtPeriodEnd?: boolean | null
  providerLinked?: boolean | null
  /** Set on PAST_DUE_GRACE: until this point we still let them work. */
  graceUntil?: string | null
  features: Record<string, string>
  products: string[]
  billingAvailable?: boolean
}

// LOCAL-mode escape hatch — every feature true so a no-SaaS dev
// environment never sees a gated UI. Must include every key the
// SaaS plan_features catalog can return; missing keys here cause
// local devs to see the locked state for new gates. Keep in sync
// with the SaaS DatabaseSeeder feature list.
const ALL_FEATURES: SubscriptionData['features'] = {
  max_team_members: 'unlimited', max_guests: 'unlimited',
  max_properties: 'unlimited', max_loyalty_members: 'unlimited',
  ai_insights: 'true', ai_avatars: 'true', custom_branding: 'true',
  api_access: 'true', push_notifications: 'true', mobile_app: 'true',
  nfc_cards: 'true', priority_support: 'dedicated',
  // Pricing v2 (2026-06-07) — Enterprise-only gates.
  time_management: 'true', admin_ai: 'true', brands: 'true',
  // Pricing v3 (2026-06-08) — Growth+/Enterprise gates.
  campaigns: 'true', reviews: 'true', engagement: 'true',
  wallet: 'true', chatbot: 'true',
  // Landing page builder (2026-08-24) — Enterprise-only, same reason
  // as the gates above.
  landing_pages: 'true',
}
const ALL_PRODUCTS = ['crm', 'chat', 'loyalty', 'education', 'avatar', 'booking']

/**
 * Whether this browser asks for the subscription at all: only where a staff member is signed in.
 *
 * Billing is a staff concern. A signed-in loyalty member 401s on the endpoint, and so does nobody at all: until
 * 2026-12-04 every signed-out page (sign-in, a tool's sign-up, the list of tools) asked once a minute for as long as
 * it stayed open, because the full admin's assistant is mounted on every route and asks before it looks for a
 * session. The session is read as the request itself would send it (`storedSessionToken`): no token, no question.
 */
export function asksSubscription(storage: Pick<Storage, 'getItem'>): boolean {
  if (storedSessionToken(storage) === null) return false
  try { return JSON.parse(storage.getItem('loyalty-auth') || 'null')?.state?.user?.user_type !== 'member' }
  catch { return false }
}

export function useSubscription() {
  let asks = true
  try { if (typeof window !== 'undefined') asks = asksSubscription(localStorage) }
  catch { /* the storage cannot be read: let the request decide, as before */ }

  const { data, isLoading } = useQuery<SubscriptionData>({
    queryKey: ['subscription-status'],
    enabled: asks,
    // Bounded, not the shared `api` instance's default (none) — this is a
    // per-call timeout, deliberately scoped to just this request rather
    // than a global change to `lib/api.ts` (which every call in the app
    // shares, including long-running AI generation calls that legitimately
    // need more than a few seconds). Round-1 review: GatedRoute's `wait`
    // state (see lib/gateDecision.ts) has no terminal condition of its own
    // — it holds PageLoader for as long as isLoading is true. With
    // `retry: false` below, an unbounded stalled request left `isLoading`
    // true forever, turning what used to be "bounce to /" into "spinner
    // forever" for a super_admin on a gated route. 15s gives headroom over
    // AuthController::subscription()'s own 5s upstream SaaS timeout
    // (Http::timeout(5) in the live-SaaS-query branch) while still giving
    // isLoading a real deadline; once it fires, react-query's error state
    // flips isLoading false and the gate falls through to its normal
    // "not entitled" redirect — the same terminal outcome the old code had
    // for this case, just reachable again instead of hanging.
    queryFn: () => api.get('/v1/auth/subscription', { timeout: 15_000 }).then(r => r.data),
    // Tight refetch policy. Billing status is the gate that decides whether
    // the user keeps using the product, so we want the wall to flip on
    // within a minute of trial expiry — not the previous 5 min worst case.
    staleTime: 60_000,
    refetchInterval: (q) => {
      const d = q.state.data as SubscriptionData | undefined
      if (!d) return 60_000
      // Once active, no need to poll aggressively.
      if (d.status === 'ACTIVE') return 5 * 60_000
      if (d.status === 'TRIALING') {
        if (!d.trialEnd) return 60_000
        const ms = new Date(d.trialEnd).getTime() - Date.now()
        if (ms < 0) return 15_000       // expired but cache says trialing — push hard
        if (ms <= 86_400_000) return 30_000  // last 24h: every 30s
        return 60_000                   // earlier in trial: every 60s
      }
      // EXPIRED / NO_PLAN — keep polling so re-subscription auto-unlocks.
      return 30_000
    },
    refetchOnWindowFocus: true,
    retry: false,
  })

  // Client-side fail-safe: even with no API call, treat a passed trialEnd as
  // EXPIRED. Caps how long the user can see a stale "TRIALING" status from
  // the cache — the wall shows immediately on the first render after the
  // trialEnd timestamp passes, even before the next refetch lands.
  const isClientExpired = !!(
    data?.status === 'TRIALING' &&
    data?.trialEnd &&
    new Date(data.trialEnd).getTime() < Date.now()
  )

  // Only grant all features in LOCAL dev mode (no SaaS configured).
  // While loading or for any real status, use the actual plan data.
  const isLocal = data?.status === 'LOCAL'
  const features = isLocal ? ALL_FEATURES : (data?.features ?? {})
  const products = isLocal ? ALL_PRODUCTS : (data?.products ?? [])
  const rawStatus = data?.status ?? (isLoading ? 'LOADING' : 'NO_PLAN')
  const status = isClientExpired ? 'EXPIRED' : rawStatus

  const hasFeature = (key: string): boolean => {
    // Loading: return false. Audit found the previous "assume true
    // while loading" produced a worse UX — a Starter/Growth user would
    // see Planner / Brands / AiChat render as unlocked for ~200ms then
    // snap to locked. Showing locked state immediately is honest; the
    // user sees the lock badge from first paint and there's no
    // teasing-then-revoking flash. LOCAL-mode keeps the "everything
    // true" shortcut (the entire LOCAL branch is unconditional).
    if (isLocal) return true
    if (isLoading) return false
    const v = features[key]
    if (!v) return false
    if (v === 'true' || v === 'unlimited') return true
    if (v === 'false') return false
    const n = Number(v)
    return !isNaN(n) && n > 0
  }

  const hasProduct = (slug: string): boolean => {
    if (isLoading || isLocal) return true
    return products.includes(slug)
  }

  const billingAvailable = data?.billingAvailable ?? false

  // Derived UX hints. These let the Layout banner know what to show
  // without re-implementing the date math in three places.
  const trialDaysLeft = (() => {
    if (status !== 'TRIALING' || !data?.trialEnd) return null
    const ms = new Date(data.trialEnd).getTime() - Date.now()
    if (ms <= 0) return 0
    return Math.ceil(ms / 86_400_000)
  })()
  const inPastDueGrace = status === 'PAST_DUE_GRACE'
  const graceDaysLeft = (() => {
    if (!inPastDueGrace || !data?.graceUntil) return null
    const ms = new Date(data.graceUntil).getTime() - Date.now()
    if (ms <= 0) return 0
    return Math.ceil(ms / 86_400_000)
  })()

  return {
    data, isLoading, status, features, products,
    hasFeature, hasProduct, billingAvailable,
    trialDaysLeft, inPastDueGrace, graceDaysLeft,
  }
}

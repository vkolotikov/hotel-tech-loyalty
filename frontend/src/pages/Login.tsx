import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Lock, Mail, User, Building2, Check, X, Phone,
  ShieldCheck, Eye, EyeOff, ArrowLeft, Globe, ChevronDown,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { SUPPORTED_LANGUAGES, type LangCode } from '../i18n'
import { ALL_FEATURES, PLAN_FEATURES, POPULAR_PLAN_SLUG, PLAN_TAGLINES, featureLabel, featureDetail, planTagline } from '../lib/planFeatures'
import { detectIndustryFromWindow, type IndustryId } from '../lib/industryHosts'
import { localisedIndustryCopy, PICKER_INDUSTRIES, type IndustryCopy } from '../lib/industryCopy'
import { landingPath, safeRedirect } from '../appointments/lib/landing'
import { AccessOffNotice } from '../components/AccessOffNotice'
import { sessionBoundTask } from '../lib/sessionBoundTask'
import { IndustryTiles } from './IndustryTiles'
import { accountStepProblem, authPath, emailFromFragment, industryOrder, packagesFor, productCopy, productHome, productTrialTerms, sharedProductWords, signupCodeIsOnItsWay, signupWords, viewFromPath, type ModulePlan, type SignupProduct } from './productSignup'
import { countryName, DIAL_CODES, flagOf, fullPhone, guessCountry } from '../lib/dialCodes'
import { packageWords, wantsPackages } from './productPackages'
import { ProductPackages } from './PackageCards'

/**
 * Industry Platform Plan Phase 2 — registration captures industry at
 * signup time so the new org lands pre-configured. Detection order:
 *   1. localStorage `signup_industry` — survives the email-verify
 *      round-trip when the user closes + re-opens the page mid-flow.
 *   2. Hostname (sub-brand domain → industry id, umbrella → null).
 *   3. Null → render the 4-card picker as step 1 of the trial view.
 * Industry then gets POSTed in /v1/auth/trial body; backend validates +
 * stamps it on the new org row + applies CRM/Planner presets atomically.
 */
const SIGNUP_INDUSTRY_KEY = 'signup_industry'

function readPersistedIndustry(): IndustryId | null {
  try {
    const raw = localStorage.getItem(SIGNUP_INDUSTRY_KEY)
    if (!raw) return null
    return (PICKER_INDUSTRIES as readonly string[]).includes(raw) ? (raw as IndustryId) : null
  } catch {
    return null
  }
}

function persistIndustry(industry: IndustryId | null): void {
  try {
    if (industry) localStorage.setItem(SIGNUP_INDUSTRY_KEY, industry)
    else localStorage.removeItem(SIGNUP_INDUSTRY_KEY)
  } catch { /* private mode, quota — silently skip */ }
}

const INDUSTRY_ICONS: Record<IndustryId, string> = {
  hotel: '🏨',
  beauty: '💅',
  medical: '🩺',
  restaurant: '🍽️',
  legal: '⚖️',
  real_estate: '🏘️',
  education: '🎓',
  fitness: '🏋️',
  services: '🤝',
  other: '🏢',
}

/**
 * Umbrella host industry picker. Renders when the user lands on
 * `app.hexa-tech.uk/register` (the umbrella SPA host has no fixed
 * industry — decision #8 of the Industry Platform Plan).
 */
function IndustryPicker({
  onPick,
  onCancel,
}: {
  onPick: (industry: IndustryId) => void
  onCancel?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white mb-1">{t('auth.picker.title', 'What kind of business do you run?')}</h2>
        <p className="text-sm text-slate-400">
          {t('auth.picker.subtitle', "We'll preconfigure your workspace with the right pipeline, planner, vocabulary and AI for your industry. You can change this later in Settings.")}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {PICKER_INDUSTRIES.map((id) => {
          const copy = localisedIndustryCopy(id, t)
          return (
            <button
              key={id}
              type="button"
              onClick={() => onPick(id)}
              className="group text-left p-4 rounded-xl border border-white/10 bg-slate-950/40 hover:border-blue-500/40 hover:bg-blue-500/4 transition"
            >
              <div className="flex items-start gap-3">
                <span className="text-2xl leading-none mt-0.5">{INDUSTRY_ICONS[id]}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white text-[15px]">{copy.brand}</div>
                  <div className="text-xs text-slate-400 mt-1 line-clamp-2">{copy.heroSub}</div>
                </div>
              </div>
            </button>
          )
        })}
      </div>
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-slate-400 hover:text-white transition flex items-center gap-1.5"
        >
          <ArrowLeft size={14} /> Back to sign in
        </button>
      )}
    </div>
  )
}

const BRAND_LOGO_URL =
  (import.meta.env.VITE_BRAND_LOGO_URL as string | undefined) ||
  // Customer-facing brand is HexaTech (legal: HexaTech Technology Group).
  // The umbrella + login views show the parent HexaTech logo; sub-brand
  // host detection (Phase 4) can override via VITE_BRAND_LOGO_URL or by
  // picking an industry, which swaps to the appropriate sub-brand
  // monogram fallback when the image fails to load.
  //
  // Absolute path on purpose — the asset lives at Laravel's public root
  // (`public/assets/images/`), NOT inside the Vite SPA bundle which
  // mounts at `/spa/`. Using `BASE_URL` here would resolve to
  // `/spa/assets/images/...` which doesn't exist.
  '/assets/images/hexatech_logo.webp'

function BrandMark({ onClick, compact = false, brand = 'HexaTech', monogram = 'HX' }: {
  onClick?: () => void
  compact?: boolean
  /** Industry Platform Plan Phase 3 — sub-brand display name in the SVG fallback. */
  brand?: string
  /** Two-letter monogram on the tile. */
  monogram?: string
}) {
  const [failed, setFailed] = useState(false)
  const Wrapper = onClick ? 'button' : 'div'
  // Bumped (2026-06-07) — the previous 72px height felt cramped in
  // the wide hero column. 112px gives the brand mark proper visual
  // weight without overwhelming the trial bullets below. Compact
  // variant (used on tighter contexts) stays a touch smaller.
  const height = compact ? 72 : 112

  if (BRAND_LOGO_URL && !failed) {
    return (
      <Wrapper onClick={onClick} className="relative z-10 inline-flex items-center gap-3 text-left">
        <img
          src={BRAND_LOGO_URL}
          alt={brand}
          onError={() => setFailed(true)}
          // max-width caps a wide-aspect logo (the HexaTech mark is
          // significantly wider than tall) so it doesn't stretch the
          // hero column header on small viewports. Browser scales
          // proportionally because we set height + max-width.
          style={{ height, width: 'auto', maxWidth: 360, display: 'block' }}
          className="drop-shadow-lg"
        />
      </Wrapper>
    )
  }

  return (
    <Wrapper onClick={onClick} className="relative z-10 inline-flex items-center gap-3 text-left">
      <span className="w-9 h-9 rounded-[10px] flex items-center justify-center font-bold text-[13px] tracking-wide bg-linear-to-br from-blue-500 to-sky-500 shadow-lg shadow-blue-500/30">{monogram}</span>
      <span className="text-[17px] font-semibold">{brand}</span>
    </Wrapper>
  )
}

/** Per-industry monogram for the BrandMark SVG fallback.
 * Restaurant is 'HX' (HospitalityTech) to disambiguate from
 * hotel's 'HT' — when the BRAND_LOGO_URL image fails to load, both
 * brands would otherwise show the same two-letter monogram and
 * destroy the per-sub-brand visual distinction. The GTM-deferred
 * industries (legal / real_estate / education / fitness / services)
 * also use 'HX' since they fall back to the umbrella brand. */
const INDUSTRY_MONOGRAM: Record<IndustryId, string> = {
  hotel: 'HT',
  beauty: 'BT',
  medical: 'MT',
  restaurant: 'HX',
  legal: 'HX',
  real_estate: 'HX',
  education: 'HX',
  fitness: 'HX',
  services: 'HX',
  other: 'HX',
}

/**
 * Compact language switcher used inside the auth card header. Public
 * (no auth required) — the full LangSwitcher in src/components is
 * sidebar-only because it syncs to the user's server-side preference
 * via /v1/admin/me/preferences. Here we just flip i18n in memory and
 * rely on i18next-browser-languagedetector to persist to localStorage.
 * On successful registration the chosen language is passed to the
 * /v1/auth/trial endpoint so it's stored as the user's preference.
 */
function InlineLangPicker({ i18n }: { i18n: any }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])
  const current = SUPPORTED_LANGUAGES.find(l => l.code === i18n.language)
    ?? SUPPORTED_LANGUAGES.find(l => l.code === i18n.resolvedLanguage)
    ?? SUPPORTED_LANGUAGES[0]
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title={`Language: ${current.label}`}
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-white/8 hover:border-white/20 text-xs text-slate-300 transition"
      >
        <Globe size={13} className="text-slate-400" />
        <span className="inline-flex items-center justify-center min-w-[26px] h-5 px-1.5 rounded-sm text-[10px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/30">
          {current.code}
        </span>
        <span className="hidden sm:inline text-[11px] text-slate-300">{current.label}</span>
        <ChevronDown size={12} className={'text-slate-500 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && (
        <div className="absolute top-full right-0 mt-1.5 min-w-[190px] rounded-lg border border-white/8 bg-slate-900/95 backdrop-blur-md shadow-xl py-1 z-50">
          {SUPPORTED_LANGUAGES.map((l: { code: LangCode; label: string; flag: string }) => {
            const isActive = l.code === current.code
            return (
              <button
                key={l.code}
                type="button"
                onClick={() => { i18n.changeLanguage(l.code); setOpen(false) }}
                className={'flex items-center gap-2.5 w-full px-2.5 py-1.5 text-sm transition-colors ' +
                  (isActive ? 'bg-blue-500/10 text-white' : 'text-slate-300 hover:bg-white/4 hover:text-white')}
              >
                <span className={'inline-flex items-center justify-center min-w-[28px] h-5 px-1.5 rounded-sm text-[10px] font-bold uppercase tracking-wider border ' +
                  (isActive
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                    : 'bg-slate-800 text-slate-400 border-white/8')}>
                  {l.code}
                </span>
                <span className="flex-1 text-left">{l.label}</span>
                {isActive && <Check size={13} className="text-blue-400 shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

type View = 'login' | 'trial' | 'verify' | 'forgot' | 'reset'
type BillingInterval = 'monthly' | 'yearly'

interface PlanData {
  id: string
  name: string
  slug: string
  description: string
  monthlyAmount: number
  yearlyAmount: number
  currency: string
  trialDays: number
  planProducts?: { product: { name: string } }[]
  planFeatures?: { feature: { name: string; key: string }; value: string }[]
}


/** Hardcoded fallback — mirrors the SaaS plan catalog so prices never go stale.
 *  Industry-neutral descriptions (post HexaTech rebrand) — the trial card
 *  serves hotels + salons + clinics + restaurants + 4 more verticals. */
const FALLBACK_PLANS: PlanData[] = [
  {
    id: 'starter', name: 'Starter', slug: 'starter',
    description: 'For single-location service businesses getting started with customer data, basic loyalty and the member mobile app.',
    monthlyAmount: 14900, yearlyAmount: 149000, currency: 'usd', trialDays: 7,
  },
  {
    id: 'growth', name: 'Growth', slug: 'growth',
    description: 'For growing businesses that need bookings, AI chat, campaigns, reviews and member engagement.',
    monthlyAmount: 26900, yearlyAmount: 269000, currency: 'usd', trialDays: 7,
  },
  {
    id: 'enterprise', name: 'Enterprise', slug: 'enterprise',
    description: 'For multi-location and multi-brand operators — adds the Time Management Platform, staff AI copilot, API access and a 99.9% uptime SLA.',
    monthlyAmount: 35900, yearlyAmount: 359000, currency: 'usd', trialDays: 7,
  },
]

const pathToView = (pathname: string): View => viewFromPath(pathname)

/**
 * The sign-in screen. With `product` it is HexaTech Loyalty's or HexaTech Content's own (owner 2026-11-02:
 * /loyalty/login, /loyalty/register, /content/…): the product's words and price, a trial of that product alone,
 * and its staff land in its workspace. Everything else (verification, reset, single sign-on) is the same screen.
 */
export function Login({ product }: { product?: SignupProduct } = {}) {
  const location = useLocation()
  const initialHasToken = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('token')
  const [view, setView] = useState<View>(pathToView(location.pathname))
  const [ssoLoading, setSsoLoading] = useState(initialHasToken)
  // A landing page's trial form hands the address over in the fragment (emailFromFragment says why not the query).
  const [email, setEmail] = useState(() => (typeof window !== 'undefined' && pathToView(location.pathname) === 'trial' ? emailFromFragment(window.location.hash) : ''))
  // Kept from the first draw: the field that takes the focus must not jump while the person types.
  const [cameWithEmail] = useState(email !== '')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [hotelName, setHotelName] = useState('')
  const [selectedPlan, setSelectedPlan] = useState('growth')
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('monthly')
  const [plans, setPlans] = useState<PlanData[]>([])
  // A product's page: its catalogue rows from GET /v1/modules (the server's prices), null until they arrive.
  const [modulePlans, setModulePlans] = useState<ModulePlan[] | null>(null)
  // Mobile plan cards render collapsed (included rows only) — three fully
  // expanded cards put ~1,400px between the form and the submit button.
  const [expandedPlans, setExpandedPlans] = useState<Record<string, boolean>>({})
  const [isMobilePlanView, setIsMobilePlanView] = useState(
    typeof window !== 'undefined' && window.innerWidth < 768
  )
  useEffect(() => {
    const onResize = () => setIsMobilePlanView(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Verification state
  const [codeDigits, setCodeDigits] = useState(['', '', '', '', '', ''])
  const [, setCodeSent] = useState(false)
  const [verified, setVerified] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const inputRefs = useRef<(HTMLInputElement | null)[]>([])
  // True while a verify-code POST is in flight — see verifyCode.
  const verifyingRef = useRef(false)

  // Password reset state
  const [showPassword, setShowPassword] = useState(false)
  const [resetCode, setResetCode] = useState('')
  const [resetPassword, setResetPassword] = useState('')
  const [resetConfirm, setResetConfirm] = useState('')
  const [resetSent, setResetSent] = useState(false)
  const [resetDone, setResetDone] = useState(false)

  const navigate = useNavigate()
  // The address is in the field now: it leaves the address bar and this history entry with the rest of the fragment.
  useEffect(() => {
    if (cameWithEmail && location.hash) navigate(location.pathname + location.search, { replace: true })
  }, [cameWithEmail, location.hash, location.pathname, location.search, navigate])
  const [searchParams] = useSearchParams()
  const { setAuth } = useAuthStore()
  const { t, i18n } = useTranslation()

  // ─── Industry detection (Phase 2) ───────────────────────────────────────
  // Resolution: localStorage (survives verify round-trip) → sub-brand
  // hostname → null (triggers picker on umbrella). Strict-mode detection
  // returns null for app.hexa-tech.uk + any unmapped staging host so the
  // picker fires rather than silently falling through to hotel.
  const [pickedIndustry, setPickedIndustry] = useState<IndustryId | null>(() => {
    const persisted = readPersistedIndustry()
    if (persisted) return persisted
    return detectIndustryFromWindow(true) // strict
  })
  // `pickedViaPicker` distinguishes a hostname-derived industry from an
  // umbrella-picker-derived one. On sub-brand domains the chip stays
  // hidden (the user already SEES the sub-brand via tab title + hero +
  // form chrome — no need to re-confirm). On the umbrella OR after the
  // user re-picks mid-flow, the chip renders with a "change" link so
  // they can switch back. State-driven so the chip is consistent on the
  // first render after picking (an earlier draft read localStorage in
  // the render path, which lagged the effect that writes it).
  const [pickedViaPicker, setPickedViaPicker] = useState<boolean>(() => {
    // If localStorage holds a value but hostname doesn't, the user must
    // have picked previously on the umbrella.
    return readPersistedIndustry() !== null && detectIndustryFromWindow(true) === null
  })
  const industryCopy: IndustryCopy = localisedIndustryCopy(pickedIndustry, t)
  const productWords = product ? productCopy(product, t) : null
  const productTabTitle = productWords?.tabTitle
  const shared = sharedProductWords(t)
  const signup = signupWords(t)
  // A product's page: every trial starts on Standard, monthly (owner 2026-11-03); the customer picks Lite, Standard
  // or Pro when the trial ends, in billing. The catalogue is still read for the trial's length and whether it is sold.
  const productPlans = product && modulePlans ? packagesFor(modulePlans, product) : null
  const chosenPlan = productPlans?.packages.find(p => p.key === 'standard')?.plan ?? null
  const trialDays = chosenPlan?.trial_days || 7
  // The two steps: 1 the account (email, password), 2 the business. Going back keeps what was typed.
  const [trialStep, setTrialStep] = useState<1 | 2>(1)
  const [phoneCountry, setPhoneCountry] = useState(() => guessCountry(typeof navigator !== 'undefined' ? navigator.languages : undefined))
  // A product's page asks the type of business in step 2 when neither the host nor an earlier visit named one
  // (it is sent as `industry`, so the workspace is set up as before); fixed at the first render so choosing one
  // does not hide the field.
  const [askIndustry] = useState(() => pickedIndustry === null)
  const [industryMissing, setIndustryMissing] = useState(false)
  // Billing was read and does not sell this product yet: no trial to start here.
  const productUnavailable = chosenPlan?.available === false
  // Show the umbrella picker only when the user is on the trial view AND
  // we don't have an industry from hostname or localStorage yet.
  const needsPicker = pickedIndustry === null

  // Persist picked industry so closing + re-opening the tab mid-flow
  // doesn't re-prompt + so the verify-code round-trip preserves choice.
  useEffect(() => {
    persistIndustry(pickedIndustry)
  }, [pickedIndustry])

  // Capture the page's pre-mount title ONCE so cleanup restores the
  // actual original — not whatever industry title was set on the
  // previous render. Otherwise a sub-brand swap from hotel → beauty
  // would write 'BeautyTech.uk — Sign in' into the cleanup's captured
  // original on the next render, and unmount would leave the wrong
  // title in the document.
  const originalTitleRef = useRef<string>(typeof document !== 'undefined' ? document.title : '')
  useEffect(() => {
    // When the visitor has picked an industry, use that sub-brand's
    // tab title (e.g. "HotelTechAI — Sign in"). Otherwise default to
    // the parent brand on the umbrella + login views so the tab
    // doesn't mis-identify as a sub-brand the visitor never chose.
    document.title = productTabTitle ?? (pickedIndustry ? industryCopy.tabTitle : 'HexaTech — Sign in')
    return () => { document.title = originalTitleRef.current }
  }, [industryCopy.tabTitle, pickedIndustry, productTabTitle])

  // Handle SaaS JWT login via URL param. We deliberately use raw fetch here
  // (not the shared axios `api` instance) because its global 401 interceptor
  // hard-redirects to `/login`, which would strip the `?token=` query and
  // lose the handoff context, leaving the user staring at a blank login form
  // with no error. A direct fetch lets us surface the real failure reason
  // and keep the user on the SSO loading screen until we decide what to do.
  useEffect(() => {
    const saasToken = searchParams.get('token')
    if (!saasToken) { setSsoLoading(false); return }

    // Only honour local paths so an open-redirect via `?redirect=https://evil`
    // isn't possible.
    const redirectTo = safeRedirect(searchParams.get('redirect'))

    const base = (api.defaults.baseURL || '').replace(/\/$/, '')
    return sessionBoundTask(async (signal) => {
        const res = await fetch(base + '/v1/auth/me', {
          signal,
          headers: { Authorization: 'Bearer ' + saasToken, Accept: 'application/json' },
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body?.message || body?.error || `Sign-in failed (${res.status})`)
        return body
      }, (body) => {
        setAuth(saasToken, body, body.staff)
        navigate(landingPath(body, redirectTo), { replace: true })
      }, (err) => {
        setError(err instanceof Error ? err.message : 'Could not complete single sign-on. Please try signing in below.')
        useAuthStore.getState().logout()
        setSsoLoading(false)
      })
  }, [searchParams, setAuth, navigate])

  // Fetch plans on mount — use fallback only if API fails. A product's page reads the modules' catalogue instead,
  // which always answers with a price (billing's, or the built-in one when billing cannot be read).
  useEffect(() => {
    if (product) {
      api.get('/v1/modules').then(({ data }) => setModulePlans(Array.isArray(data?.plans) ? data.plans : []))
        .catch(() => setModulePlans([]))
      return
    }
    api.get('/v1/plans').then(({ data }) => {
      setPlans(data.plans?.length ? data.plans : FALLBACK_PLANS)
    }).catch(() => setPlans(FALLBACK_PLANS))
  }, [product])

  // Countdown timer for resend
  useEffect(() => {
    if (countdown <= 0) return
    const t = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [countdown])

  // Sync view with URL path (ignore transient 'verify' state)
  useEffect(() => {
    if (view !== 'verify') {
      setView(pathToView(location.pathname))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const { data } = await api.post('/v1/auth/login', { email, password })
      setAuth(data.token, data.user, data.staff)
      // Members and staff share one sign-in but land in different apps.
      // Before the portal existed, a member who signed in here was bounced
      // straight back by ProtectedRoute's staff-only check. A local
      // `?redirect=` (the appointments workspace sends one) is honoured.
      navigate(landingPath(data.user, productHome(product, safeRedirect(searchParams.get('redirect')), data.user)), { replace: true })
    } catch (err: any) {
      setError(err.response?.data?.message || 'Invalid credentials. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleSendCode = async () => {
    if (!email) { setError('Please enter your email first.'); return }
    setLoading(true)
    setError('')
    try {
      await api.post('/v1/auth/send-code', { email, name })
      setCodeSent(true)
      setCountdown(60)
      setView('verify')
    } catch (err: any) {
      // Mail outage → skip verification and go straight to the trial.
      // The backend returns 502 on a send failure; this previously only
      // matched 503, so the fallback was dead code and an SMTP outage
      // stranded every signup at "Could not send verification email".
      if (err.response?.status === 502 || err.response?.status === 503) {
        await handleTrial()
        return
      }
      if (err.response?.status === 429) {
        // The 1-per-60s resend guard. Reuse the visible countdown instead
        // of a bare error so the user knows it's a wait, not a failure —
        // but only when a code really is on its way: the server says
        // `code_sent: false` when the earlier request never sent one, and
        // "enter the code we sent" would then be a wait for nothing.
        if (signupCodeIsOnItsWay(err.response?.data)) {
          setCodeSent(true)
          setCountdown(err.response?.data?.retry_after ?? 60)
          setView('verify')
          return
        }
        setError(t('auth.verify.not_sent_yet', 'No code has been sent yet. Please wait a minute, then try again.'))
        return
      }
      setError(err.response?.data?.error || 'Could not send verification code.')
    } finally {
      setLoading(false)
    }
  }

  const handleCodeChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return
    const newDigits = [...codeDigits]
    newDigits[index] = value.slice(-1)
    setCodeDigits(newDigits)

    // Auto-advance to next input
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus()
    }

    // Auto-submit when all 6 digits are entered
    const fullCode = newDigits.join('')
    if (fullCode.length === 6) {
      verifyCode(fullCode)
    }
  }

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !codeDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus()
    }
  }

  const handleCodePaste = (e: React.ClipboardEvent) => {
    e.preventDefault()
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (pasted.length === 6) {
      const digits = pasted.split('')
      setCodeDigits(digits)
      inputRefs.current[5]?.focus()
      verifyCode(pasted)
    }
  }

  const verifyCode = async (code: string) => {
    // Guard against double-fire: typing the sixth digit AND pasting (or a
    // fast re-render) could submit twice, and every duplicate that lost
    // the race counted as a failed attempt toward the 5-attempt lockout.
    if (verifyingRef.current) return
    verifyingRef.current = true
    setLoading(true)
    setError('')
    try {
      await api.post('/v1/auth/verify-code', { email, code })
      setVerified(true)
      // Small delay for the checkmark animation, then proceed to create account
      setTimeout(() => handleTrial(), 500)
    } catch (err: any) {
      setError(err.response?.data?.error || 'Invalid code. Please try again.')
      setCodeDigits(['', '', '', '', '', ''])
      inputRefs.current[0]?.focus()
    } finally {
      verifyingRef.current = false
      setLoading(false)
    }
  }

  const handleTrial = async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.post('/v1/auth/trial', {
        name,
        email,
        // A product's page has a country-code picker beside the number; the server still takes one string.
        phone: product ? fullPhone(phoneCountry, phone) : phone,
        password,
        hotel_name: hotelName,
        // A product's page starts a trial of that product alone (its plan slug is the product's name).
        ...(product ? productTrialTerms(product) : { plan: selectedPlan, billing_interval: billingInterval }),
        // Persist signup language as the new user's preference so they
        // land in the admin in the right locale on first sign-in.
        language: i18n.language?.split('-')[0] || 'en',
        // Phase 2 — captured industry. Backend validates against the
        // canonical 8-id allowlist + normalises aliases. Optional on
        // wire so legacy clients keep working; backend falls back to
        // 'hotel' if absent or invalid.
        industry: pickedIndustry ?? undefined,
      })
      // Successful signup — clear the persisted industry so a later
      // logout + re-register from the same browser doesn't auto-apply
      // last time's industry without an explicit choice.
      persistIndustry(null)
      setAuth(data.token, data.user, data.staff)
      // The sign-up answer carries the workspaces: a product's new customer lands in its workspace.
      navigate(landingPath(data.user, productHome(product, '/', data.user)))
    } catch (err: any) {
      // A refusal with a code (`not_available`) carries its sentence in `message`.
      const body = err.response?.data
      setError((body?.message && /^[a-z_]+$/.test(body?.error ?? '') ? body.message : body?.error) || body?.message || 'Registration failed. Please try again.')
      setVerified(false)
      setCodeDigits(['', '', '', '', '', ''])
    } finally {
      setLoading(false)
    }
  }

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await api.post('/v1/auth/forgot-password', { email })
      setResetSent(true)
      navigate(authPath(product, 'reset-password'))
    } catch (err: any) {
      setError(err.response?.data?.message || 'Could not send reset code. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (resetPassword !== resetConfirm) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await api.post('/v1/auth/reset-password', {
        email,
        code: resetCode,
        password: resetPassword,
        password_confirmation: resetConfirm,
      })
      setResetDone(true)
      setTimeout(() => {
        setPassword(resetPassword)
        setResetCode('')
        setResetPassword('')
        setResetConfirm('')
        setResetDone(false)
        setResetSent(false)
        navigate(authPath(product, 'login'))
      }, 1800)
    } catch (err: any) {
      setError(err.response?.data?.message || 'Invalid or expired reset code.')
    } finally {
      setLoading(false)
    }
  }

  const formatPrice = (cents: number, currency: string) => {
    const amount = cents / 100
    const symbol = currency === 'eur' ? '\u20AC' : '$'
    return symbol + amount.toLocaleString()
  }

  const getPlanPrice = (plan: PlanData) => {
    if (billingInterval === 'yearly') {
      return formatPrice(Math.round(plan.yearlyAmount / 12), plan.currency)
    }
    return formatPrice(plan.monthlyAmount, plan.currency)
  }

  // ─── SSO handoff in progress ────────────────────────────────────────────────
  // While we exchange the SaaS JWT for a loyalty session, don't flash the
  // login form — the user just set their password and expects to be signed in.
  if (ssoLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-hx-060b1e text-white">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-400">{t('auth.sso.loading', 'Signing you in…')}</p>
        </div>
      </div>
    )
  }

  // ─── Verify View ────────────────────────────────────────────────────────────
  if (view === 'verify') {
    return (
      <div className="min-h-screen bg-linear-to-br from-hx-0d0d0d via-hx-111118 to-hx-0d0d0d flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div className={`w-16 h-16 mx-auto mb-4 rounded-2xl flex items-center justify-center shadow-lg transition-all duration-500 ${verified ? 'bg-green-500 shadow-green-500/20' : 'bg-linear-to-br from-primary-500 to-primary-700 shadow-primary-500/20'}`}>
              {verified ? <Check size={32} className="text-white" /> : <ShieldCheck size={32} className="text-white" />}
            </div>
            <h1 className="text-2xl font-bold text-white">
              {verified ? t('auth.verify.verified_title', 'Verified!') : t('auth.verify.title', 'Verify Your Email')}
            </h1>
            <p className="text-gray-500 mt-1">
              {verified ? 'Creating your account...' : `Enter the 6-digit code sent to ${email}`}
            </p>
            {verified && (
              <div className="flex justify-center mt-4">
                <div className="w-6 h-6 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
              </div>
            )}
          </div>

          {!verified && (
            <div className="bg-hx-141419 rounded-2xl border border-white/6 p-8">
              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-6 text-sm">
                  {error}
                </div>
              )}

              {/* Code inputs */}
              <div className="flex justify-center gap-2 sm:gap-3 mb-6" onPaste={handleCodePaste}>
                {codeDigits.map((digit, i) => (
                  <input
                    key={i}
                    ref={el => { inputRefs.current[i] = el }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={e => handleCodeChange(i, e.target.value)}
                    onKeyDown={e => handleCodeKeyDown(i, e)}
                    // Locked while a verification is in flight or already
                    // accepted — edits during either fired extra verify-code
                    // POSTs that burned brute-force attempts.
                    disabled={loading || verified}
                    className="w-11 h-12 sm:w-12 sm:h-14 text-center text-xl sm:text-2xl font-bold bg-hx-1e1e24 border border-white/8 rounded-xl text-white focus:outline-hidden focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all disabled:opacity-60"
                    autoFocus={i === 0}
                  />
                ))}
              </div>

              {loading && (
                <div className="flex justify-center mb-4">
                  <div className="w-6 h-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
                </div>
              )}

              <div className="text-center">
                <p className="text-xs text-gray-500 mb-3">
                  {t('auth.verify.no_code', "Didn't receive the code?")}
                </p>
                <button
                  onClick={handleSendCode}
                  disabled={countdown > 0 || loading}
                  className="text-sm text-primary-400 hover:text-primary-300 font-medium disabled:text-gray-600 disabled:cursor-not-allowed"
                >
                  {countdown > 0
                    ? t('auth.verify.resend_in', { seconds: countdown, defaultValue: 'Resend in {{seconds}}s' })
                    : t('auth.verify.resend', 'Resend Code')}
                </button>
              </div>

              <div className="mt-6 pt-4 border-t border-white/6 text-center">
                <button
                  onClick={() => { setView('trial'); setError(''); setCodeDigits(['', '', '', '', '', '']); setVerified(false); navigate(authPath(product, 'register')) }}
                  className="text-sm text-gray-500 hover:text-gray-400"
                >
                  {t('auth.verify.back_to_register', 'Back to registration')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ─── A product's trial: one centred card in two steps (owner 2026-11-03) ──
  if (view === 'trial' && product && productWords) {
    const field = 'w-full px-3.5 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition'
    const label = 'block text-[13px] font-medium text-slate-300 mb-1.5'
    const primary = 'w-full py-3 rounded-lg text-sm font-semibold text-on-fill bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 transition disabled:opacity-60 shadow-lg shadow-blue-500/25'
    const lang = i18n.language?.split('-')[0] || 'en'
    const countries = DIAL_CODES
      .map(d => ({ ...d, name: countryName(d.country, lang) }))
      .sort((a, b) => a.name.localeCompare(b.name, lang))
    const dial = DIAL_CODES.find(d => d.country === phoneCountry)?.dial ?? ''
    const toBusinessStep = (e: React.FormEvent) => {
      e.preventDefault()
      const problem = accountStepProblem(email, password)
      if (problem) { setError(problem === 'email' ? signup.invalidEmail : signup.shortPassword); return }
      setError('')
      setTrialStep(2)
    }
    // Step 2: the type of business is a choice of tiles, so the browser's own "required" cannot check it.
    const submitBusinessStep = (e: React.FormEvent) => {
      e.preventDefault()
      if (askIndustry && !pickedIndustry) { setIndustryMissing(true); setError(signup.chooseIndustry); return }
      handleSendCode()
    }
    return (
      <div className="relative min-h-screen bg-hx-060b1e text-white flex flex-col items-center px-4 py-6 sm:py-10">
        <div aria-hidden className="absolute inset-x-0 top-0 h-[520px] pointer-events-none"
          style={{ background: 'radial-gradient(900px 500px at 50% -10%, rgba(59,130,246,0.22), transparent 65%)' }} />
        <div className="relative z-10 w-full max-w-[440px] flex justify-end">
          <InlineLangPicker i18n={i18n} />
        </div>
        <div className="relative z-10 mt-2 mb-3 flex justify-center">
          <BrandMark onClick={() => navigate(authPath(product, 'login'))} compact brand={productWords.brand} monogram={productWords.monogram} />
        </div>
        {/* Which tool this trial is for: the logo is the suite's picture and named the product only to a screen reader. */}
        <div data-trial-product={product} className="relative z-10 mb-5 text-center">
          <p className="text-lg font-semibold leading-tight text-white">{productWords.brand}</p>
          <p className="mt-0.5 text-sm text-slate-400">{productWords.badge}</p>
        </div>

        <main className="relative z-10 w-full max-w-[440px] rounded-2xl border border-white/8 bg-slate-900/50 sm:backdrop-blur-md p-6 sm:p-8 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.5)]">
          <div role="progressbar" aria-label={signup.step(trialStep)} aria-valuemin={1} aria-valuemax={2} aria-valuenow={trialStep}
            data-trial-step={trialStep} className="flex gap-1.5 mb-6">
            <span className="h-1 flex-1 rounded-full bg-blue-500" />
            <span className={'h-1 flex-1 rounded-full transition-colors ' + (trialStep === 2 ? 'bg-blue-500' : 'bg-white/10')} />
          </div>

          {trialStep === 1 ? (
            <>
              <div className="text-center mb-6">
                <h1 className="text-[24px] leading-tight tracking-tight font-semibold text-white mb-1.5">{signup.accountTitle(trialDays)}</h1>
                <p className="text-sm text-slate-400">{t('auth.register.subtitle', 'No credit card required. Cancel anytime.')}</p>
              </div>
              {error && <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
              {productUnavailable && <p className="text-[13px] text-amber-300 mb-4">{shared.unavailable(productWords.brand)}</p>}
              <form onSubmit={toBusinessStep} noValidate className="space-y-4">
                <div>
                  <label htmlFor="trial-email" className={label}>{t('auth.login.email', 'Email')}</label>
                  <input id="trial-email" name="email" type="email" autoComplete="email" inputMode="email" autoFocus={!cameWithEmail}
                    value={email} onChange={e => setEmail(e.target.value.trim().toLowerCase())}
                    placeholder={t('auth.common.email_placeholder', 'you@company.com')} className={field} />
                </div>
                <div>
                  <label htmlFor="trial-password" className={label}>{t('auth.login.password', 'Password')}</label>
                  <div className="relative">
                    <input id="trial-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" autoFocus={cameWithEmail}
                      value={password} onChange={e => setPassword(e.target.value)} minLength={8}
                      placeholder={t('auth.common.password_placeholder', 'At least 8 characters')} className={field + ' pr-10'} />
                    <button type="button" onClick={() => setShowPassword(s => !s)}
                      aria-label={showPassword ? signup.hidePassword : signup.showPassword}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-white hover:bg-white/5 rounded-md transition">
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={productUnavailable} className={primary}>{signup.continue}</button>
              </form>
              <p className="mt-6 text-center text-sm text-slate-400">
                {t('auth.register.have_account', 'Already have an account?')}{' '}
                <button onClick={() => { navigate(authPath(product, 'login')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{t('auth.register.sign_in', 'Sign in')}</button>
              </p>
            </>
          ) : (
            <>
              <div className="text-center mb-6">
                <h1 className="text-[24px] leading-tight tracking-tight font-semibold text-white mb-1.5">{signup.businessTitle}</h1>
                <p className="text-sm text-slate-400">{signup.businessSubtitle(productWords.brand)}</p>
              </div>
              {error && <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
              <form onSubmit={submitBusinessStep} className="space-y-4">
                <div>
                  <label htmlFor="trial-name" className={label}>{t('auth.register.name', 'Your Name')}</label>
                  <input id="trial-name" name="name" type="text" autoComplete="name" autoFocus required
                    value={name} onChange={e => setName(e.target.value)}
                    placeholder={t('auth.register.name_placeholder', 'John Smith')} className={field} />
                </div>
                <div>
                  <label htmlFor="trial-business" className={label}>{signup.businessName}</label>
                  <input id="trial-business" name="organization" type="text" autoComplete="organization" required
                    value={hotelName} onChange={e => setHotelName(e.target.value)} maxLength={100}
                    placeholder={signup.businessPlaceholder} className={field} />
                </div>
                {askIndustry && (
                  <div>
                    <p id="trial-industry-label" className={label + ' mb-0.5'}>{signup.businessType}</p>
                    <p className="text-[12px] text-slate-500 mb-2">{signup.industryHint}</p>
                    <IndustryTiles ids={industryOrder(product)} labels={signup.industry} value={pickedIndustry} labelledBy="trial-industry-label"
                      invalid={industryMissing} onChange={id => { setPickedIndustry(id); setIndustryMissing(false); if (error === signup.chooseIndustry) setError('') }} />
                  </div>
                )}
                <div>
                  <label htmlFor="trial-phone" className={label}>{t('auth.register.phone', 'Phone')}</label>
                  <div className="flex gap-2">
                    <div className="relative shrink-0">
                      <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center gap-1.5 pl-3 pr-7 text-sm text-white">
                        <span>{flagOf(phoneCountry)}</span><span>{dial}</span>
                      </span>
                      <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-500" />
                      <select aria-label={signup.countryCode} name="tel-country-code" value={phoneCountry}
                        onChange={e => setPhoneCountry(e.target.value)}
                        className="h-full w-[108px] appearance-none rounded-lg border border-white/12 bg-slate-950/60 text-transparent focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 cursor-pointer">
                        {countries.map(c => <option key={c.country} value={c.country} className="text-slate-900">{c.name} ({c.dial})</option>)}
                      </select>
                    </div>
                    <input id="trial-phone" name="tel" type="tel" autoComplete="tel" inputMode="tel" required
                      value={phone} onChange={e => setPhone(e.target.value)}
                      placeholder={signup.phonePlaceholder} className={field + ' min-w-0'} />
                  </div>
                </div>
                <button type="submit" disabled={loading || productUnavailable} className={primary + ' flex items-center justify-center gap-2'}>
                  {loading ? signup.sending : signup.start}
                </button>
                <p className="text-[11px] text-slate-500 text-center">{t('auth.register.verification_hint', "We'll send a verification code to your email. No credit card required.")}</p>
              </form>
              <button type="button" onClick={() => { setTrialStep(1); setError('') }}
                className="mt-5 mx-auto flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition">
                <ArrowLeft size={14} /> {signup.back}
              </button>
            </>
          )}
        </main>
        {!productUnavailable && (
          <ProductPackages product={product} brand={productWords.brand} plans={modulePlans} trialDays={trialDays} startOpen={wantsPackages(location.search)} />
        )}
        <p className="relative z-10 mt-6 text-center text-xs text-slate-500">
          <button onClick={() => { navigate('/tools'); setError('') }} className="text-blue-400 hover:text-blue-300">{packageWords(t).allTools}</button>
          <span aria-hidden="true"> · </span>
          {shared.fullSuite}{' '}
          <button onClick={() => { navigate('/register'); setError('') }} className="text-blue-400 hover:text-blue-300">{shared.seePlans}</button>
        </p>
      </div>
    )
  }

  // ─── Login / Trial / Forgot / Reset Views — Split-screen premium ─────────
  const isTrial = view === 'trial'
  const isForgot = view === 'forgot'
  const isReset = view === 'reset'

  // Phase 2 — sub-brand-aware hero copy on the trial view. When the
  // visitor HAS picked an industry (sub-brand domain or umbrella
  // picker), INDUSTRY_COPY drives the headline + bullets so they
  // match the vertical they landed via. Otherwise (login / forgot /
  // reset / umbrella host pre-pick) the copy is HexaTech-generic —
  // service-business framing, not hotel-flavoured, because the
  // umbrella covers hotel + beauty + medical + restaurant + 4 more.
  const heroTitle = productWords && !isForgot && !isReset
    ? productWords.hero
    : isTrial
    ? industryCopy.hero
    : isForgot || isReset
      ? t('auth.hero.locked_out_title', 'Locked out? No problem.')
      : t('auth.hero.default_title', 'One platform. More bookings. Stronger loyalty.')
  const heroSubtitle = productWords && !isForgot && !isReset
    ? productWords.heroSub
    : isTrial
    ? industryCopy.heroSub
    : isForgot
      ? 'Enter your email and we\'ll send a 6-digit reset code. Valid for 15 minutes.'
      : isReset
        ? 'Enter the code from your email and choose a new password.'
        : 'AI assistants, bookings, CRM, loyalty and analytics — for hotels, salons, clinics, restaurants and more.'

  const formTitle = isTrial
    ? (productWords ? productWords.registerTitle : t('auth.register.title', 'Start your free trial'))
    : isForgot
      ? 'Reset your password'
      : isReset
        ? 'Choose a new password'
        : t('auth.login.subtitle', 'Welcome back')
  const formSubtitle = isTrial
    ? t('auth.register.subtitle', 'No credit card required. Cancel anytime.')
    : isForgot
      ? 'We\'ll email you a 6-digit code.'
      : isReset
        ? `Code sent to ${email}`
        : productWords ? productWords.loginSubtitle : 'Sign in to your HexaTech workspace'

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-hx-060b1e text-white">
      {/* ─── Hero ──────────────────────────────────────────────── */}
      <aside className="relative overflow-hidden hidden lg:flex flex-col justify-between p-14 border-r border-white/6"
        style={{
          background:
            'radial-gradient(1200px 600px at 10% 0%, rgba(59,130,246,0.35), transparent 60%),' +
            'radial-gradient(900px 500px at 100% 100%, rgba(14,165,233,0.28), transparent 60%),' +
            'linear-gradient(135deg, #060b1e 0%, #0a1635 45%, #0b2556 100%)',
        }}
      >
        <div aria-hidden className="absolute inset-0 pointer-events-none opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px),' +
              'linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at 50% 30%, #000 40%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse at 50% 30%, #000 40%, transparent 75%)',
          }}
        />
        <div aria-hidden className="absolute -top-32 -left-32 w-[420px] h-[420px] rounded-full blur-[80px] bg-blue-500/40 pointer-events-none" />
        <div aria-hidden className="absolute -bottom-36 -right-24 w-[380px] h-[380px] rounded-full blur-[80px] bg-sky-400/30 pointer-events-none" />

        <BrandMark
          onClick={() => navigate(authPath(product, 'login'))}
          // When the visitor has explicitly picked an industry (sub-
          // brand domain or umbrella picker), use that sub-brand's
          // name + monogram. Otherwise default to HexaTech / HX so
          // the umbrella + login / forgot / reset views read as the
          // parent brand instead of hotel-flavoured.
          brand={productWords ? productWords.brand : pickedIndustry ? industryCopy.brand : 'HexaTech'}
          monogram={productWords ? productWords.monogram : pickedIndustry ? INDUSTRY_MONOGRAM[pickedIndustry] : 'HX'}
        />

        <div className="relative z-10 max-w-[520px]">
          <span className="inline-block text-[11px] font-medium tracking-[0.08em] uppercase px-3 py-1.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/25 mb-6">
            {productWords ? productWords.badge : t('auth.hero.badge', 'AI-native service business suite')}
          </span>
          <h2 className="text-[42px] leading-[1.1] tracking-tight font-semibold mb-4 bg-linear-to-b from-white to-slate-300 bg-clip-text text-transparent">
            {heroTitle}
          </h2>
          <p className="text-[16px] leading-[1.55] text-slate-400 max-w-[460px] mb-7">{heroSubtitle}</p>

          <ul className="space-y-3">
            {/* Phase 2 — bullets reflect the industry the visitor is
                signing up for. On the login / forgot / reset views fall
                back to industry-neutral hospitality framing; INDUSTRY_COPY
                always has 3 bullets per industry to keep the layout
                visually consistent. */}
            {(productWords && !isForgot && !isReset
              ? productWords.bullets
              : isTrial
              ? industryCopy.heroBullets
              : [
                  'Unified CRM, loyalty and booking engine',
                  'AI copilot for staff, smart chatbot for guests',
                  'Live chat inbox, visitor tracking and automation',
                ]
            ).map((t) => (
              <li key={t} className="flex gap-3 items-start text-sm text-slate-300">
                <span className="shrink-0 w-[22px] h-[22px] rounded-full inline-flex items-center justify-center text-[12px] font-bold bg-green-500/15 text-green-400 border border-green-500/25">✓</span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 text-xs text-slate-500">{t('auth.footer.copyright', { year: new Date().getFullYear(), defaultValue: '© {{year}} HexaTech. All rights reserved.' })}</div>
      </aside>

      {/* ─── Form column ───────────────────────────────────────── */}
      <main className="relative flex flex-col justify-center px-5 py-8 sm:px-14 sm:py-12"
        style={{
          background:
            'radial-gradient(circle at 80% 10%, rgba(59,130,246,0.08), transparent 55%), #0b1226',
        }}
      >
        <div className="lg:hidden mb-6 self-start">
          <BrandMark
            onClick={() => navigate(authPath(product, 'login'))}
            compact
            brand={productWords ? productWords.brand : industryCopy.brand}
            monogram={productWords ? productWords.monogram : pickedIndustry ? INDUSTRY_MONOGRAM[pickedIndustry] : 'HT'}
          />
        </div>

        <div className={`w-full mx-auto rounded-2xl border border-white/8 sm:bg-slate-900/50 sm:backdrop-blur-md p-6 sm:p-9 sm:shadow-[0_20px_60px_-20px_rgba(0,0,0,0.5)] ${isTrial ? (product ? 'max-w-[440px] lg:max-w-[620px]' : 'max-w-[440px] lg:max-w-[940px]') : 'max-w-[440px]'}`}>
          <div className="flex items-start justify-between gap-3 mb-6">
            <div className="min-w-0">
              {(isForgot || isReset) && (
                <button
                  onClick={() => { navigate(authPath(product, 'login')); setError('') }}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 mb-3"
                >
                  <ArrowLeft size={14} /> Back to sign in
                </button>
              )}
              <h1 className="text-[26px] leading-tight tracking-tight font-semibold text-white mb-1.5">{formTitle}</h1>
              <p className="text-sm text-slate-400">{formSubtitle}</p>
            </div>
            <InlineLangPicker i18n={i18n} />
          </div>

          {view === 'login' && <AccessOffNotice reason={searchParams.get('reason')} />}
          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">
              {error}
            </div>
          )}

          {/* ── Login ───────────────────────────────────────── */}
          {view === 'login' && (
            <>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="signin-email" className="block text-[13px] font-medium text-slate-300 mb-1.5">{t('auth.login.email', 'Email')}</label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      id="signin-email" name="email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
                      autoFocus required placeholder={t('auth.common.email_placeholder', 'you@company.com')}
                      className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <label htmlFor="signin-password" className="block text-[13px] font-medium text-slate-300">{t('auth.login.password', 'Password')}</label>
                    <button type="button" onClick={() => { navigate(authPath(product, 'forgot-password')); setError('') }}
                      className="text-xs text-blue-400 hover:text-blue-300">{t('auth.login.forgot_password', 'Forgot password?')}</button>
                  </div>
                  <div className="relative">
                    <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      id="signin-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
                      required placeholder={t('auth.login.password', 'Password')}
                      className="w-full pl-9 pr-10 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition"
                    />
                    <button type="button" tabIndex={-1} onClick={() => setShowPassword(s => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-white hover:bg-white/5 rounded-md transition">
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full py-3 rounded-lg text-sm font-medium text-on-fill bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 transition disabled:opacity-60 shadow-lg shadow-blue-500/25">
                  {loading ? t('auth.login.submitting', 'Signing in…') : t('auth.login.submit', 'Sign in')}
                </button>
              </form>
              <p className="mt-6 text-center text-sm text-slate-400">
                {t('auth.login.no_account', "Don't have an account?")}{' '}
                <button onClick={() => { navigate(authPath(product, 'register')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{t('auth.login.create_account', 'Create one')}</button>
              </p>
            </>
          )}

          {/* ── Trial / Register ────────────────────────────── */}
          {view === 'trial' && needsPicker && (
            <IndustryPicker
              onPick={(id) => { setPickedIndustry(id); setPickedViaPicker(true) }}
              onCancel={() => { setView('login'); navigate(authPath(product, 'login')) }}
            />
          )}
          {view === 'trial' && !needsPicker && (
            <>
              {/* Picked-industry chip: lets the user confirm + change mid-flow.
                  Only renders when the umbrella picker actually fired
                  (sub-brand-domain visitors are showing their own brand
                  via tab title + hero + form chrome already, no
                  re-confirmation needed). State-driven so the chip
                  appears on the SAME render the picker dismisses on —
                  reading localStorage in the render path lagged behind
                  the persist-on-effect cycle. */}
              {pickedViaPicker && (
                <div className="flex items-center justify-between text-xs mb-3 px-3 py-2 rounded-lg bg-blue-500/8 border border-blue-500/20 text-blue-200">
                  <span>{t('auth.register.configuring_for', 'Configuring for')} <strong>{industryCopy.brand}</strong></span>
                  <button
                    type="button"
                    onClick={() => { setPickedIndustry(null); setPickedViaPicker(false) }}
                    className="text-blue-300 hover:text-white transition underline-offset-2 hover:underline"
                  >
                    change
                  </button>
                </div>
              )}
              <div className="bg-green-500/10 border border-green-500/25 text-green-400 text-xs rounded-lg px-3.5 py-2.5 mb-4">
                <strong className="font-semibold">{t('auth.register.welcome_banner_title', { noun: industryCopy.workspaceNoun, defaultValue: 'Welcome to your new {{noun}}:' })}</strong>{' '}{t('auth.register.welcome_banner_body', 'full access to CRM, Loyalty, Booking engine and AI Chatbot during your trial.')}
              </div>
              <form onSubmit={e => { e.preventDefault(); handleSendCode() }} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[13px] font-medium text-slate-300 mb-1.5">{t('auth.register.name', 'Your Name')}</label>
                    <div className="relative">
                      <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input type="text" value={name} onChange={e => setName(e.target.value)} required placeholder={t('auth.register.name_placeholder', 'John Smith')}
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-slate-300 mb-1.5">{industryCopy.orgLabel}</label>
                    <div className="relative">
                      <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input type="text" value={hotelName} onChange={e => setHotelName(e.target.value)} maxLength={100} required placeholder={industryCopy.orgPlaceholder}
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[13px] font-medium text-slate-300 mb-1.5">Email</label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input type="email" value={email} onChange={e => setEmail(e.target.value.trim().toLowerCase())} required placeholder={t('auth.common.email_placeholder', 'you@company.com')}
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-slate-300 mb-1.5">{t('auth.register.phone', 'Phone')}</label>
                    <div className="relative">
                      <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} required placeholder={t('auth.register.phone_placeholder', '+1 234 567 8900')}
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-slate-300 mb-1.5">{t('auth.login.password', 'Password')}</label>
                  <div className="relative">
                    <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                      required minLength={8} placeholder={t('auth.common.password_placeholder', 'At least 8 characters')}
                      className="w-full pl-9 pr-10 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    <button type="button" tabIndex={-1} onClick={() => setShowPassword(s => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-white hover:bg-white/5 rounded-md transition">
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <label className="block text-[13px] font-medium text-slate-300">{t('auth.plans.heading', 'Choose your plan')}</label>
                    <div className="flex items-center gap-2">
                      <span className={'text-xs ' + (billingInterval === 'monthly' ? 'text-white' : 'text-slate-500')}>{t('auth.plans.monthly', 'Monthly')}</span>
                      <button type="button" onClick={() => setBillingInterval(b => b === 'monthly' ? 'yearly' : 'monthly')}
                        className={'relative w-10 h-5 rounded-full transition-colors ' + (billingInterval === 'yearly' ? 'bg-blue-600' : 'bg-white/10')}>
                        <div className={'absolute left-0 top-0.5 w-4 h-4 rounded-full bg-on-fill transition-transform ' + (billingInterval === 'yearly' ? 'translate-x-5' : 'translate-x-0.5')} />
                      </button>
                      <span className={'text-xs ' + (billingInterval === 'yearly' ? 'text-white' : 'text-slate-500')}>
                        {t('auth.plans.yearly', 'Yearly')} <span className="text-green-400 text-[10px]">{t('auth.plans.save_pct', 'Save ~17%')}</span>
                      </span>
                    </div>
                  </div>

                  {/* Full feature comparison — same taxonomy as the admin
                      Billing page so prospects see exactly what they'll
                      get once they sign in. Click any card to select. */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {plans.length === 0
                      ? [0, 1, 2].map((i) => (
                          <div key={i} className="rounded-xl border border-white/8 bg-slate-950/50 p-4 animate-pulse">
                            <div className="h-4 w-20 bg-white/10 rounded-sm" />
                            <div className="h-6 w-24 bg-white/10 rounded-sm mt-3" />
                            <div className="space-y-2 mt-4">
                              {Array.from({ length: 6 }).map((_, j) => (
                                <div key={j} className="h-3 w-full bg-white/5 rounded-sm" />
                              ))}
                            </div>
                          </div>
                        ))
                      : plans.map((p) => {
                          const isSelected = selectedPlan === p.slug
                          const isPopular = p.slug === POPULAR_PLAN_SLUG
                          const features = PLAN_FEATURES[p.slug] || {}
                          // Phase 2 — on the popular plan card, industry-
                          // aware tagline ("For growing salons + spas")
                          // overrides the hotel-flavoured PLAN_TAGLINES
                          // default. Non-popular cards keep the
                          // plan-specific PLAN_TAGLINES copy (Starter /
                          // Enterprise) because the sub-brand framing
                          // doesn't apply to every tier.
                          // The industry-aware tagline ("For growing
                          // studios + gyms") takes priority on the popular
                          // card — previously p.description always shadowed
                          // it, so the per-industry line was dead code.
                          const tagline = (isPopular ? industryCopy.planTagline : null)
                            || p.description
                            || PLAN_TAGLINES[p.slug]
                            || ''
                          return (
                            <button
                              key={p.slug}
                              type="button"
                              onClick={() => setSelectedPlan(p.slug)}
                              className={
                                'relative rounded-xl border p-4 text-left transition-all flex flex-col ' +
                                (isSelected
                                  ? 'border-blue-500 bg-blue-500/6 ring-1 ring-blue-500/30'
                                  : isPopular
                                    ? 'border-blue-500/30 bg-blue-500/2 hover:border-blue-500/60'
                                    : 'border-white/8 bg-slate-950/50 hover:border-white/25')
                              }
                            >
                              {isPopular && !isSelected && (
                                <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-blue-500 text-on-fill text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                                  {t('auth.plans.most_popular', 'Most Popular')}
                                </div>
                              )}
                              {isSelected && (
                                <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-blue-500 text-on-fill text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider inline-flex items-center gap-1">
                                  <Check size={10} /> {t('auth.plans.selected', 'Selected')}
                                </div>
                              )}

                              <div className="font-semibold text-white text-sm">{p.name}</div>
                              <div className="mt-1.5 mb-0.5">
                                <span className="text-xl font-bold text-white">{getPlanPrice(p)}</span>
                                <span className="text-slate-400 text-[11px]">{t('auth.plans.per_month', '/mo')}{billingInterval === 'yearly' ? ' ' + t('auth.plans.billed_yearly', 'billed yearly') : ''}</span>
                              </div>
                              {tagline && (
                                <p className="text-[11px] leading-snug text-slate-400 mb-3 mt-1 line-clamp-4">{planTagline(p.slug, tagline, t)}</p>
                              )}

                              <div className="space-y-1 mb-3 flex-1">
                                {ALL_FEATURES
                                  // On phones the three stacked cards put
                                  // ~1,400px of feature rows between the form
                                  // and the submit button. Collapsed cards
                                  // show only what the plan INCLUDES; the
                                  // full comparison stays on sm+ screens.
                                  .filter((f) => {
                                    if (expandedPlans[p.slug] || !isMobilePlanView) return true
                                    const v = features[f.key]
                                    return v === true || typeof v === 'string'
                                  })
                                  .map((f) => {
                                  const val = features[f.key]
                                  // Explicit inclusion only. `val !== false`
                                  // rendered every row as included for any
                                  // slug missing from PLAN_FEATURES —
                                  // an unknown SaaS plan showed a full
                                  // green-tick column of features it never
                                  // granted.
                                  const included = val === true || typeof val === 'string'
                                  const detail = typeof val === 'string' ? val : null
                                  return (
                                    <div key={f.key} className={'flex items-start gap-1.5 text-[11px] ' + (!included ? 'opacity-40' : '')}>
                                      {included
                                        ? <Check size={10} className="text-green-400 shrink-0 mt-0.5" />
                                        : <X size={10} className="text-slate-500 shrink-0 mt-0.5" />}
                                      <span className={included ? 'text-slate-300' : 'text-slate-500 line-through'}>
                                        {featureLabel(f.key, t)}{detail ? ` — ${featureDetail(p.slug, f.key, detail, t)}` : ''}
                                      </span>
                                    </div>
                                  )
                                })}
                                {isMobilePlanView && (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => { e.stopPropagation(); setExpandedPlans(x => ({ ...x, [p.slug]: !x[p.slug] })) }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setExpandedPlans(x => ({ ...x, [p.slug]: !x[p.slug] })) } }}
                                    className="inline-block text-[11px] text-blue-400 hover:text-blue-300 pt-1 cursor-pointer"
                                  >
                                    {expandedPlans[p.slug] ? t('auth.plans.show_less', 'Show less') : t('auth.plans.show_all', 'See everything included')}
                                  </span>
                                )}
                              </div>

                              <div className="text-[10px] text-slate-500 text-center pt-2 border-t border-white/5">
                                {t('auth.plans.trial_included', { days: p.trialDays, defaultValue: '{{days}}-day free trial included' })}
                              </div>
                            </button>
                          )
                        })}
                  </div>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full py-3 rounded-lg text-sm font-medium text-on-fill bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 transition disabled:opacity-60 shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2">
                  {loading ? 'Sending code…' : (<><ShieldCheck size={16} /> {t('auth.register.submit', 'Verify Email & Start Trial')}</>)}
                </button>
                <p className="text-[11px] text-slate-500 text-center">{t('auth.register.verification_hint', "We'll send a verification code to your email. No credit card required.")}</p>
              </form>
              <p className="mt-6 text-center text-sm text-slate-400">
                {t('auth.register.have_account', 'Already have an account?')}{' '}
                <button onClick={() => { navigate(authPath(product, 'login')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{t('auth.register.sign_in', 'Sign in')}</button>
              </p>
            </>
          )}
          {/* The full suite's sign-up names the tools sold on their own (owner 2026-12-04), at the business-type step too. */}
          {view === 'trial' && !product && (
            <p data-one-tool="" className="mt-3 text-center text-sm text-slate-400">
              {packageWords(t).oneTool}{' '}
              <button type="button" onClick={() => { navigate('/tools'); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{packageWords(t).allTools}</button>
            </p>
          )}

          {/* ── Forgot password ─────────────────────────────── */}
          {view === 'forgot' && (
            <>
              <form onSubmit={handleForgot} className="space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-[13px] font-medium text-slate-300 mb-1.5">Email</label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input id="forgot-email" name="email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus required placeholder={t('auth.common.email_placeholder', 'you@company.com')}
                      className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                  </div>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full py-3 rounded-lg text-sm font-medium text-on-fill bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 transition disabled:opacity-60 shadow-lg shadow-blue-500/25">
                  {loading ? 'Sending…' : 'Send reset code'}
                </button>
              </form>
              <p className="mt-6 text-center text-sm text-slate-400">
                Remembered it?{' '}
                <button onClick={() => { navigate(authPath(product, 'login')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">Back to sign in</button>
              </p>
            </>
          )}

          {/* ── Reset password ──────────────────────────────── */}
          {view === 'reset' && (
            resetDone ? (
              <div className="text-center py-4 flex flex-col items-center gap-2">
                <div className="w-14 h-14 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center">
                  <Check size={28} className="text-green-400" />
                </div>
                <h3 className="text-lg font-semibold text-white mt-1">Password updated</h3>
                <p className="text-sm text-slate-400">Redirecting you to sign in…</p>
              </div>
            ) : (
              <>
                {resetSent && (
                  <div className="bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs rounded-lg px-3.5 py-2.5 mb-4">
                    A 6-digit code has been sent to <strong className="text-white">{email}</strong>. It expires in 15 minutes.
                  </div>
                )}
                <form onSubmit={handleReset} className="space-y-4">
                  <div>
                    <label htmlFor="reset-code" className="block text-[13px] font-medium text-slate-300 mb-1.5">Reset code</label>
                    <input id="reset-code" name="code" type="text" autoComplete="one-time-code" value={resetCode} onChange={e => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required maxLength={6} inputMode="numeric" placeholder="123456" autoFocus
                      className="w-full px-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-center text-lg tracking-[0.4em] font-mono text-white placeholder-slate-600 transition" />
                  </div>
                  <div>
                    <label htmlFor="reset-password" className="block text-[13px] font-medium text-slate-300 mb-1.5">New password</label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input id="reset-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={resetPassword} onChange={e => setResetPassword(e.target.value)}
                        required minLength={8} placeholder={t('auth.common.password_placeholder', 'At least 8 characters')}
                        className="w-full pl-9 pr-10 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                      <button type="button" tabIndex={-1} onClick={() => setShowPassword(s => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-white hover:bg-white/5 rounded-md transition">
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reset-confirm" className="block text-[13px] font-medium text-slate-300 mb-1.5">Confirm new password</label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input id="reset-confirm" name="password_confirmation" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={resetConfirm} onChange={e => setResetConfirm(e.target.value)}
                        required minLength={8} placeholder={t('auth.reset.repeat_placeholder', 'Repeat your new password')}
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-sm text-white placeholder-slate-600 transition" />
                    </div>
                  </div>
                  <button type="submit" disabled={loading}
                    className="w-full py-3 rounded-lg text-sm font-medium text-on-fill bg-linear-to-br from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 transition disabled:opacity-60 shadow-lg shadow-blue-500/25">
                    {loading ? 'Updating…' : 'Update password'}
                  </button>
                </form>
                <p className="mt-6 text-center text-sm text-slate-400">
                  <button onClick={() => { navigate(authPath(product, 'login')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">Back to sign in</button>
                </p>
              </>
            )
          )}
        </div>
      </main>
    </div>
  )
}

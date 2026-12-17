import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { isAxiosError } from 'axios'
import {
  Lock, Mail, Check,
  ShieldCheck, Eye, EyeOff, ArrowLeft, Globe, ChevronDown,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { SUPPORTED_LANGUAGES, type LangCode } from '../i18n'
import { detectIndustryFromWindow, type IndustryId } from '../lib/industryHosts'
import { localisedIndustryCopy, PICKER_INDUSTRIES, type IndustryCopy } from '../lib/industryCopy'
import { landingPath, safeRedirect } from '../appointments/lib/landing'
import { AccessOffNotice } from '../components/AccessOffNotice'
import { sessionBoundTask } from '../lib/sessionBoundTask'
import { IndustryTiles } from './IndustryTiles'
import { accountStepProblem, authPath, emailFromFragment, industryOrder, packagesFor, productCopy, productHome, productTrialTerms, sharedProductWords, signupCodeIsOnItsWay, signupWords, viewFromPath, type ModulePlan, type SignupProduct } from './productSignup'
import { countryName, DIAL_CODES, flagOf, fullPhone, guessCountry } from '../lib/dialCodes'
import { packageWords, suitePlansOnly, wantsPackages, type SuitePlan } from './productPackages'
import { ProductPackages, SuitePlans } from './PackageCards'
import { PlanCurrencyPicker } from './PlanCurrencyPicker'
import { usePlanCurrency } from '../hooks/usePlanCurrency'
import { DISPLAY_PRICES } from './planPrices'
import { SignInMethods } from './SignInMethods'
import type { SignInContext, TrialProof } from './webSignIn'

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
  const height = compact ? 52 : 112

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
          style={{ height, width: 'auto', maxWidth: compact ? '100%' : 360, objectFit: 'contain', display: 'block' }}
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
function InlineLangPicker() {
  const { i18n } = useTranslation()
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
    <div ref={ref} className="relative shrink-0" onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
      <button
        type="button"
        aria-expanded={open}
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
        <div className="absolute top-full right-0 mt-1.5 min-w-[190px] rounded-lg border border-white/10 bg-slate-900 shadow-xl py-1 z-50">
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

type BillingInterval = 'monthly' | 'yearly'

type AuthError = { message?: string; error?: string; errors?: Record<string, string[]>; retry_after?: number }

function authErrorResponse(error: unknown) {
  return isAxiosError<AuthError>(error) ? error.response : undefined
}

/**
 * The sign-in screen. With `product` it is HexaTech Loyalty's or HexaTech Content's own (owner 2026-11-02:
 * /loyalty/login, /loyalty/register, /content/…): the product's words and price, a trial of that product alone,
 * and its staff land in its workspace. Everything else (verification, reset, single sign-on) is the same screen.
 */
export function Login({ product }: { product?: SignupProduct } = {}) {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [ssoFailed, setSsoFailed] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const routeView = viewFromPath(location.pathname)
  const view = codeSent && routeView === 'trial' ? 'verify' : routeView
  // A landing page's trial form hands the address over in the fragment (emailFromFragment says why not the query).
  const [email, setEmail] = useState(() => (typeof window !== 'undefined' && routeView === 'trial' ? emailFromFragment(window.location.hash) : ''))
  const [cameWithEmail] = useState(email !== '')
  const [passwordMode, setPasswordMode] = useState(false)
  const [password, setPassword] = useState('')
  const [trialProof, setTrialProof] = useState<TrialProof | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [hotelName, setHotelName] = useState('')
  const [selectedPlan, setSelectedPlan] = useState('growth')
  const [billingInterval, setBillingInterval] = useState<BillingInterval>('monthly')
  const [plans, setPlans] = useState<SuitePlan[] | null>(null)
  const picker = usePlanCurrency()
  // A product's page: its catalogue rows from GET /v1/modules (the server's prices), null until they arrive.
  const [modulePlans, setModulePlans] = useState<ModulePlan[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Verification state
  const [codeDigits, setCodeDigits] = useState(['', '', '', '', '', ''])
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
  // The two steps: 1 the account, 2 the business. Going back keeps what was typed.
  const [trialStep, setTrialStep] = useState<1 | 2>(1)
  const [phoneCountry, setPhoneCountry] = useState(() => guessCountry(typeof navigator !== 'undefined' ? navigator.languages : undefined))
  // A product's page asks the type of business in step 2 when neither the host nor an earlier visit named one
  // (it is sent as `industry`, so the workspace is set up as before); fixed at the first render so choosing one
  // does not hide the field. The full suite's page asks it unless the host names one (owner 2026-12-07: the
  // umbrella's own page of business types is gone); an earlier visit's choice is only pre-selected there.
  const [hostIndustry] = useState(() => detectIndustryFromWindow(true))
  const [askIndustry] = useState(() => (product ? pickedIndustry === null : hostIndustry === null))
  const [industryMissing, setIndustryMissing] = useState(false)
  // Billing was read and does not sell this product yet: no trial to start here.
  const productUnavailable = chosenPlan?.available === false

  function signIn(data: { token: string; user: Parameters<typeof setAuth>[1]; staff?: Parameters<typeof setAuth>[2] }, redirect: string) {
    setAuth(data.token, data.user, data.staff)
    navigate(landingPath(data.user, productHome(product, redirect, data.user)), { replace: true })
  }

  const methods = {
    email, onEmail: setEmail, onLogin: signIn, registering: view === 'trial',
    passwordMode, onPasswordMode: setPasswordMode,
    clearError: () => setError(''),
    disabled: loading || (view === 'trial' && productUnavailable),
    context: { plan: selectedPlan, period: billingInterval, redirect: safeRedirect(searchParams.get('redirect')) },
    onRestore: (saved: SignInContext) => {
      setSelectedPlan(saved.plan)
      setBillingInterval(saved.period)
    },
    onTrial: (proof: TrialProof) => {
      setTrialProof(proof)
      setEmail(proof.email)
      setName(proof.name)
      setPasswordMode(false)
      setPassword('')
      setError('')
      setTrialStep(2)
      setCodeSent(false)
      if (view !== 'trial') navigate(authPath(product, 'register'))
    },
  }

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
    if (!saasToken) return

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
        setSsoFailed(true)
      })
  }, [searchParams, setAuth, navigate])

  // Only registration needs prices. Currency changes reuse the same catalogue and keep the form intact.
  useEffect(() => {
    if (view !== 'trial') return
    let active = true
    api.get(product ? '/v1/modules' : '/v1/plans', DISPLAY_PRICES)
      .then(({ data }) => Array.isArray(data?.plans) ? data.plans : [])
      .catch(() => [])
      .then(rows => {
        if (!active) return
        if (product) setModulePlans(rows)
        else setPlans(suitePlansOnly<SuitePlan>(rows))
      })
    return () => { active = false }
  }, [product, view])

  // Countdown timer for resend
  useEffect(() => {
    if (countdown <= 0) return
    const t = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [countdown])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const { data } = await api.post('/v1/auth/login', { email, password })
      // Members and staff share one sign-in but land in different apps.
      // Before the portal existed, a member who signed in here was bounced
      // straight back by ProtectedRoute's staff-only check. A local
      // `?redirect=` (the appointments workspace sends one) is honoured.
      signIn(data, safeRedirect(searchParams.get('redirect')))
    } catch (err) {
      setError(authErrorResponse(err)?.data?.message || 'Invalid credentials. Please try again.')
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
    } catch (err) {
      const response = authErrorResponse(err)
      // Mail outage → skip verification and go straight to the trial.
      // The backend returns 502 on a send failure; this previously only
      // matched 503, so the fallback was dead code and an SMTP outage
      // stranded every signup at "Could not send verification email".
      if (response?.status === 502 || response?.status === 503) {
        await handleTrial()
        return
      }
      if (response?.status === 429) {
        // The 1-per-60s resend guard. Reuse the visible countdown instead
        // of a bare error so the user knows it's a wait, not a failure —
        // but only when a code really is on its way: the server says
        // `code_sent: false` when the earlier request never sent one, and
        // "enter the code we sent" would then be a wait for nothing.
        if (signupCodeIsOnItsWay(response?.data)) {
          setCodeSent(true)
          setCountdown(response?.data?.retry_after ?? 60)
          return
        }
        setError(t('auth.verify.not_sent_yet', 'No code has been sent yet. Please wait a minute, then try again.'))
        return
      }
      setError(response?.data?.error || 'Could not send verification code.')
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
    } catch (err) {
      setError(authErrorResponse(err)?.data?.error || 'Invalid code. Please try again.')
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
        // The country-code picker sits beside the number; the server still takes one string.
        phone: fullPhone(phoneCountry, phone),
        ...(trialProof ? { trial_ticket: trialProof.ticket } : { password }),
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
    } catch (err) {
      // A refusal with a code (`not_available`) carries its sentence in `message`.
      const body = authErrorResponse(err)?.data
      if (trialProof && (!body?.errors || body.errors.proof || body.errors.account)) {
        setTrialProof(null)
        setTrialStep(1)
      }
      setError(body?.errors?.proof ? t('auth.quick.expired') : body?.errors?.account ? t('auth.quick.account')
        : (body?.message && /^[a-z_]+$/.test(body?.error ?? '') ? body.message : body?.error) || body?.message || 'Registration failed. Please try again.')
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
    } catch (err) {
      setError(authErrorResponse(err)?.data?.message || 'Could not send reset code. Please try again.')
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
        setPasswordMode(true)
        setPassword(resetPassword)
        setResetCode('')
        setResetPassword('')
        setResetConfirm('')
        setResetDone(false)
        setResetSent(false)
        navigate(authPath(product, 'login'))
      }, 1800)
    } catch (err) {
      setError(authErrorResponse(err)?.data?.message || 'Invalid or expired reset code.')
    } finally {
      setLoading(false)
    }
  }

  // ─── SSO handoff in progress ────────────────────────────────────────────────
  // While we exchange the SaaS JWT for a loyalty session, don't flash the
  // login form — the user just set their password and expects to be signed in.
  if (searchParams.get('token') && !ssoFailed) {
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
                  onClick={() => { setCodeSent(false); setError(''); setCodeDigits(['', '', '', '', '', '']); setVerified(false); navigate(authPath(product, 'register')) }}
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

  // ─── Every trial: one centred card in two steps (a product's since 2026-11-03, the full suite's since 2026-12-07) ──
  if (view === 'trial') {
    // Who the trial is for: the product, else the full suite (a sub-brand's own name on its own host).
    const trialBrand = productWords?.brand ?? (hostIndustry ? industryCopy.brand : 'HexaTech')
    const trialMonogram = productWords?.monogram ?? (hostIndustry ? INDUSTRY_MONOGRAM[hostIndustry] : 'HX')
    const trialBadge = productWords?.badge ?? t('auth.hero.badge', 'AI-native service business suite')
    const days = product ? trialDays : (plans?.find(p => p.slug === selectedPlan)?.trialDays || 7)
    const field = 'w-full px-3.5 py-2.5 bg-slate-950/60 border border-white/12 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-base sm:text-sm text-white placeholder:text-sm placeholder:text-slate-500 placeholder:text-ellipsis transition'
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
      if (trialProof) void handleTrial()
      else void handleSendCode()
    }
    return (
      <div className="relative min-h-screen bg-hx-060b1e text-white flex flex-col items-center px-4 py-4 sm:py-6">
        <div aria-hidden className="absolute inset-x-0 top-0 h-[520px] pointer-events-none"
          style={{ background: 'radial-gradient(900px 500px at 50% -10%, rgba(59,130,246,0.22), transparent 65%)' }} />
        <div className="relative z-20 mb-3 flex w-full max-w-[440px] flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 max-w-[40%]">
            <BrandMark onClick={() => navigate(authPath(product, 'login'))} compact brand={trialBrand} monogram={trialMonogram} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <PlanCurrencyPicker {...picker} />
            <InlineLangPicker />
          </div>
        </div>
        {/* Which tool this trial is for: the logo is the suite's picture and named the product only to a screen reader. */}
        {trialStep === 1 && (
          <div data-trial-product={product ?? 'suite'} className="relative z-10 mb-4 text-center">
            <p className="text-lg font-semibold leading-tight text-white">{trialBrand}</p>
            <p className="mt-0.5 text-sm text-slate-400">{trialBadge}</p>
          </div>
        )}

        <main className="relative z-10 w-full max-w-[440px] rounded-2xl border border-white/8 bg-slate-900/50 sm:backdrop-blur-md p-5 sm:p-7 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.5)]">
          <div role="progressbar" aria-label={signup.step(trialStep)} aria-valuemin={1} aria-valuemax={2} aria-valuenow={trialStep}
            data-trial-step={trialStep} className="flex gap-1.5 mb-5">
            <span className="h-1 flex-1 rounded-full bg-blue-500" />
            <span className={'h-1 flex-1 rounded-full transition-colors ' + (trialStep === 2 ? 'bg-blue-500' : 'bg-white/10')} />
          </div>

          {trialStep === 1 ? (
            <SignInMethods key={location.pathname} {...methods}
              heading={<>
                <div className="text-center mb-5">
                  <h1 className="text-[24px] leading-tight tracking-tight font-semibold text-white mb-1.5">{signup.accountTitle(days)}</h1>
                  <p className="text-sm text-slate-400">{t('auth.register.subtitle', 'No credit card required. Cancel anytime.')}</p>
                </div>
                {error && <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
                {productUnavailable && <p className="text-[13px] text-amber-300 mb-4">{shared.unavailable(trialBrand)}</p>}
              </>}
              footer={
                <p className="mt-2 border-t border-white/10 pt-4 text-center text-sm text-slate-400">
                  {t('auth.register.have_account', 'Already have an account?')}{' '}
                  <button onClick={() => { navigate(authPath(product, 'login')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{t('auth.register.sign_in', 'Sign in')}</button>
                </p>
              }>
              <form onSubmit={toBusinessStep} noValidate className="space-y-4">
                <div>
                  <label htmlFor="trial-email" className={label}>{t('auth.login.email', 'Email')}</label>
                  <input id="trial-email" name="email" type="email" autoComplete="email" inputMode="email" autoFocus={!email}
                    value={email} onChange={e => setEmail(e.target.value.trim().toLowerCase())}
                    placeholder={t('auth.common.email_placeholder', 'you@company.com')} className={field} />
                </div>
                <div>
                  <label htmlFor="trial-password" className={label}>{t('auth.login.password', 'Password')}</label>
                  <div className="relative">
                    <input id="trial-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" autoFocus={!!email}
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
            </SignInMethods>
          ) : (
            <>
              <div className="text-center mb-4">
                <h1 className="text-[24px] leading-tight tracking-tight font-semibold text-white mb-1.5">{signup.businessTitle}</h1>
                <p className="text-sm text-slate-400">{signup.businessSubtitle(trialBrand)}</p>
                {trialProof && (
                  <p className="mt-2 flex items-center justify-center gap-1.5 text-sm text-blue-200">
                    <ShieldCheck size={16} aria-hidden className="shrink-0 text-emerald-400" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{trialProof.email}</span>
                  </p>
                )}
              </div>
              {error && <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
              <form onSubmit={submitBusinessStep} className="space-y-3">
                <div className="grid items-end gap-3 min-[375px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                  <div>
                    <label htmlFor="trial-name" className={label}>{t('auth.register.name', 'Your Name')}</label>
                    <input id="trial-name" name="name" type="text" autoComplete="name" autoFocus={!trialProof?.name} required maxLength={191}
                      value={name} onChange={e => setName(e.target.value)}
                      placeholder={t('auth.register.name_placeholder', 'John Smith')} className={field} />
                  </div>
                  <div>
                    <label htmlFor="trial-business" className={label}>{signup.businessName}</label>
                    <input id="trial-business" name="organization" type="text" autoComplete="organization" autoFocus={!!trialProof?.name} required
                      value={hotelName} onChange={e => setHotelName(e.target.value)} maxLength={100}
                      placeholder={signup.businessPlaceholder} className={field} />
                  </div>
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
                  {loading ? (trialProof ? t('auth.quick.working') : signup.sending) : signup.start}
                </button>
                {!trialProof && <p className="text-[11px] text-slate-500 text-center">{t('auth.register.verification_hint', "We'll send a verification code to your email. No credit card required.")}</p>}
              </form>
              <button type="button" disabled={loading} onClick={() => { setTrialProof(null); setTrialStep(1); setError('') }}
                className="mt-2 min-h-11 mx-auto flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition">
                <ArrowLeft size={14} /> {signup.back}
              </button>
            </>
          )}
        </main>
        {(product ? modulePlans : plans)?.length === 0 ? (
          <p role="status" className="relative z-10 mt-4 text-sm text-slate-400">{t('auth.product.currency.no_prices', 'Prices are temporarily unavailable.')}</p>
        ) : product ? !productUnavailable && (
          <ProductPackages product={product} brand={trialBrand} plans={modulePlans} currency={picker.currency} trialDays={trialDays} startOpen={wantsPackages(location.search)} />
        ) : (
          <SuitePlans plans={plans} currency={picker.currency} value={selectedPlan} onChange={setSelectedPlan}
            period={billingInterval === 'yearly' ? 'YEARLY' : 'MONTHLY'} onPeriod={p => setBillingInterval(p === 'YEARLY' ? 'yearly' : 'monthly')}
            trialDays={days} startOpen={wantsPackages(location.search)} />
        )}
        {product ? (
          <p className="relative z-10 mt-6 text-center text-xs text-slate-500">
            <button onClick={() => { navigate('/tools'); setError('') }} className="text-blue-400 hover:text-blue-300">{packageWords(t).allTools}</button>
            <span aria-hidden="true"> · </span>
            {shared.fullSuite}{' '}
            <button onClick={() => { navigate('/register'); setError('') }} className="text-blue-400 hover:text-blue-300">{shared.seePlans}</button>
          </p>
        ) : (
          // The full suite's sign-up names the tools sold on their own (owner 2026-12-04).
          <p data-one-tool="" className="relative z-10 mt-6 text-center text-xs text-slate-500">
            {packageWords(t).oneTool}{' '}
            <button type="button" onClick={() => { navigate('/tools'); setError('') }} className="text-blue-400 hover:text-blue-300">{packageWords(t).allTools}</button>
          </p>
        )}
      </div>
    )
  }

  // ─── Login / Forgot / Reset Views — Split-screen premium (the trial is the centred card above) ─────────
  const isForgot = view === 'forgot'
  const isReset = view === 'reset'

  // A product's sign-in speaks in the product's words; the full suite's is HexaTech-generic — service-business
  // framing, not hotel-flavoured, because the umbrella covers hotel + beauty + medical + restaurant + 4 more.
  const heroTitle = productWords && !isForgot && !isReset
    ? productWords.hero
    : isForgot || isReset
      ? t('auth.hero.locked_out_title', 'Locked out? No problem.')
      : t('auth.hero.default_title', 'One platform. More bookings. Stronger loyalty.')
  const heroSubtitle = productWords && !isForgot && !isReset
    ? productWords.heroSub
    : isForgot
      ? 'Enter your email and we\'ll send a 6-digit reset code. Valid for 15 minutes.'
      : isReset
        ? 'Enter the code from your email and choose a new password.'
        : 'AI assistants, bookings, CRM, loyalty and analytics — for hotels, salons, clinics, restaurants and more.'

  const formTitle = isForgot
      ? 'Reset your password'
      : isReset
        ? 'Choose a new password'
        : t('auth.login.subtitle', 'Welcome back')
  const formSubtitle = isForgot
      ? 'We\'ll email you a 6-digit code.'
      : isReset
        ? `Code sent to ${email}`
        : productWords ? productWords.loginSubtitle : 'Sign in to your HexaTech workspace'

  const formHeading = (
    <>
      <div className="mb-5">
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
      {view === 'login' && <AccessOffNotice reason={searchParams.get('reason')} />}
      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">
          {error}
        </div>
      )}
    </>
  )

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
            {/* A product's own bullets; the full suite's sign-in and recovery keep the industry-neutral three. */}
            {(productWords && !isForgot && !isReset
              ? productWords.bullets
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
      <main className="relative flex min-w-0 flex-col justify-center px-4 py-5 sm:px-10 sm:py-10"
        style={{
          background:
            'radial-gradient(circle at 80% 10%, rgba(59,130,246,0.08), transparent 55%), #0b1226',
        }}
      >
        <div className="mx-auto mb-4 flex w-full max-w-[440px] items-center justify-between gap-3 lg:justify-end">
          <div className="min-w-0 lg:hidden">
            <BrandMark
              onClick={() => navigate(authPath(product, 'login'))}
              compact
              brand={productWords ? productWords.brand : industryCopy.brand}
              monogram={productWords ? productWords.monogram : pickedIndustry ? INDUSTRY_MONOGRAM[pickedIndustry] : 'HT'}
            />
          </div>
          <InlineLangPicker />
        </div>

        <div className="mx-auto w-full max-w-[440px] rounded-2xl border border-white/10 bg-slate-900/50 p-5 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.5)] sm:p-8 sm:backdrop-blur-md">
          {view !== 'login' && formHeading}

          {view === 'login' && (
            <SignInMethods key={location.pathname} {...methods} heading={formHeading}
              footer={
                <p className="mt-2 border-t border-white/10 pt-4 text-center text-sm text-slate-400">
                  {t('auth.login.no_account', "Don't have an account?")}{' '}
                  <button onClick={() => { navigate(authPath(product, 'register')); setError('') }} className="text-blue-400 hover:text-blue-300 font-medium">{t('auth.login.create_account', 'Create one')}</button>
                </p>
              }>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="signin-email" className="block text-[13px] font-medium text-slate-300 mb-1.5">{t('auth.login.email', 'Email')}</label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      id="signin-email" name="email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
                      autoFocus={!email} required placeholder={t('auth.common.email_placeholder', 'you@company.com')}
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
                      id="signin-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" autoFocus={!!email} value={password} onChange={e => setPassword(e.target.value)}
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
            </SignInMethods>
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

import { useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Lock, Eye, EyeOff, Check, AlertCircle, ArrowRight } from 'lucide-react'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { landingPath } from '../workspace/lib/landing'
import { ACTIVATION_WORDS, activationError, activationRequest, passwordProblem, readActivationLink } from './activation'

const BRAND_LOGO_URL =
  (import.meta.env.VITE_BRAND_LOGO_URL as string | undefined) ||
  `${import.meta.env.BASE_URL}hotel-tech-logo.png`

export function Activate() {
  const [params] = useSearchParams()
  const { setAuth } = useAuthStore()

  // Two emails lead here: a teammate's invitation (email + six-digit code → /v1/auth/claim) and billing's
  // "set your password" link (email + long token → /v1/auth/activate). Which one, and what is sent, is decided in
  // ./activation (tested there); the page used to send both to /v1/auth/claim, which refused every billing link.
  const link = readActivationLink(params)
  const ready = link.kind !== 'incomplete'
  const email = ready ? link.email : params.get('email') || ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  // A link without its email or its code cannot be used: said from the start, the form stays closed.
  const [error, setError] = useState(ready ? '' : ACTIVATION_WORDS.incomplete)
  const [done, setDone] = useState(false)
  const [logoFailed, setLogoFailed] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (link.kind === 'incomplete') {
      setError(ACTIVATION_WORDS.incomplete)
      return
    }
    const problem = passwordProblem(password, confirm)
    if (problem) {
      setError(problem)
      return
    }
    setLoading(true)
    try {
      const request = activationRequest(link, password, confirm)
      const { data } = await api.post(request.url, request.body)
      setDone(true)
      // Both endpoints answer { token, user } (the claim adds `member`, the activation `staff`); the Layout loads
      // /v1/auth/me on first navigation and takes the staff record from there.
      setAuth(data.token, data.user)
      // Binding a new identity remounts App/BrowserRouter at AuthSessionBoundary. Do not retain its old navigate closure.
      setTimeout(() => window.location.replace(landingPath(data.user, '/')), 800)
    } catch (err) {
      setError(activationError(link, err))
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-linear-to-br from-hx-0a1020 via-hx-0d1528 to-hx-0a1020 flex items-center justify-center p-4">
      {/* Ambient glow */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ background: 'radial-gradient(ellipse at 50% -20%, rgba(201,168,76,0.12), transparent 50%)' }}
      />

      <div className="relative w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          {!logoFailed ? (
            <img
              src={BRAND_LOGO_URL}
              alt="HotelTech"
              onError={() => setLogoFailed(true)}
              style={{ height: 72, width: 'auto', margin: '0 auto' }}
              className="drop-shadow-[0_10px_40px_rgba(201,168,76,0.25)]"
            />
          ) : (
            <div className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-linear-to-br from-hx-c9a84c to-hx-a6883c text-black font-bold text-xl shadow-lg shadow-hx-c9a84c/30">
              HT
            </div>
          )}
        </div>

        <div className="bg-hx-0f1527/90 backdrop-blur-sm rounded-2xl border border-white/6 p-8 shadow-2xl">
          {done ? (
            <div className="text-center py-6">
              <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-hx-c9a84c/15 text-hx-c9a84c mb-4 ring-1 ring-hx-c9a84c/30">
                <Check size={24} />
              </div>
              <h1 className="text-xl font-semibold text-white mb-1">You're in</h1>
              <p className="text-sm text-white/60">Taking you to your dashboard…</p>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-semibold text-white tracking-tight mb-1">Welcome aboard</h1>
              <p className="text-sm text-white/60 mb-6">
                Set a password to finish activating{email ? ` ${email}` : ' your account'}.
              </p>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-white/70 uppercase tracking-wider mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" size={16} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-black/30 border border-white/8 rounded-lg py-2.5 pl-10 pr-10 text-white text-sm focus:border-hx-c9a84c/50 focus:ring-1 focus:ring-hx-c9a84c/30 focus:outline-hidden transition"
                      placeholder="At least 8 characters"
                      autoFocus
                      disabled={loading || !ready}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/80"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-white/70 uppercase tracking-wider mb-1.5">
                    Confirm password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" size={16} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      className="w-full bg-black/30 border border-white/8 rounded-lg py-2.5 pl-10 pr-3 text-white text-sm focus:border-hx-c9a84c/50 focus:ring-1 focus:ring-hx-c9a84c/30 focus:outline-hidden transition"
                      placeholder="Re-enter password"
                      disabled={loading || !ready}
                    />
                  </div>
                </div>

                {error && (
                  <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2.5 text-xs text-red-300">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !ready}
                  className="w-full py-3 rounded-lg font-semibold text-sm text-black bg-linear-to-br from-hx-d4b357 via-hx-c9a84c to-hx-a6883c hover:from-hx-dcbc60 hover:to-hx-b59244 transition shadow-lg shadow-hx-c9a84c/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {loading ? 'Activating…' : <>Activate Account <ArrowRight size={16} /></>}
                </button>
              </form>

              <p className="text-center text-xs text-white/40 mt-6">
                Already set up?{' '}
                <Link to="/login" className="text-hx-c9a84c hover:text-hx-dcbc60 hover:underline">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </div>

        <p className="text-center text-[11px] text-white/30 mt-5">
          &copy; {new Date().getFullYear()} Hotel Tech &middot; hotel-tech.ai
        </p>
      </div>
    </div>
  )
}

export default Activate

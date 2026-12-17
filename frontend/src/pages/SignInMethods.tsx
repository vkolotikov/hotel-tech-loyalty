import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, KeyRound, Mail, MailCheck } from 'lucide-react'
import { api } from '../lib/api'
import { sessionBoundTask } from '../lib/sessionBoundTask'
import type { useAuthStore } from '../stores/authStore'
import google from '../assets/signin/google.svg'
import apple from '../assets/signin/apple.svg'
import microsoft from '../assets/signin/microsoft.svg'
import {
  availableProviders, providerNames, readReturn, signInProblem,
  type Connection, type Provider, type SignInContext, type TrialProof,
} from './webSignIn'

const logos = { google, apple, microsoft }
const storageKey = 'hexatech:signin'
type Session = Parameters<ReturnType<typeof useAuthStore.getState>['setAuth']>
type SignedIn = { token: Session[0]; user: Session[1]; staff: Session[2] }
type Result = SignedIn | Connection | TrialProof

type Props = {
  email: string
  onEmail: (value: string) => void
  onLogin: (data: SignedIn, redirect: string) => void
  onTrial: (proof: TrialProof) => void
  context: SignInContext
  onRestore: (saved: SignInContext) => void
  registering: boolean
  disabled: boolean
  clearError: () => void
  heading: ReactNode
  footer: ReactNode
  passwordMode: boolean
  onPasswordMode: (usePassword: boolean) => void
  children: ReactNode
}

const focus = ' focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300'
const submit = 'flex items-center justify-center gap-2 min-h-12 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-on-fill hover:bg-blue-700 disabled:opacity-60' + focus
const field = 'w-full min-h-12 rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/30'
const link = 'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium text-blue-300 hover:bg-white/5 hover:text-white disabled:text-slate-400' + focus

export function ProviderButtons({ enabled, disabled, begin }: {
  enabled: Provider[]; disabled: boolean; begin: (provider: Provider) => void
}) {
  const { t } = useTranslation()
  if (!enabled.length) return null
  return <>
    <div className="grid gap-2.5">
      {enabled.map(provider => (
        <button key={provider} type="button" disabled={disabled} onClick={() => begin(provider)}
          className={'relative flex min-h-12 w-full items-center justify-center rounded-lg border border-slate-600/75 px-10 py-2.5 '
            + 'bg-linear-to-b from-slate-800 to-slate-900 text-sm font-semibold text-on-fill '
            + 'enabled:hover:border-blue-400/70 enabled:hover:from-slate-700 enabled:hover:to-slate-800 enabled:active:brightness-90 '
            + 'motion-safe:transition-colors disabled:opacity-60' + focus}>
          <img alt="" src={logos[provider]} width="20" height="20"
            className={'absolute left-4 size-5 object-contain' + (provider === 'apple' ? ' invert' : '')} />
          {t('auth.quick.provider', { provider: providerNames[provider] })}
        </button>
      ))}
    </div>
    <div className="my-4 flex items-center gap-3 text-xs text-slate-300">
      <span className="h-px flex-1 bg-white/15" />{t('auth.quick.or')}<span className="h-px flex-1 bg-white/15" />
    </div>
  </>
}

/** The same choices on the suite and each product. Password recovery and invitation forms stay separate. */
export function SignInMethods(props: Props) {
  const { t } = useTranslation()
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const [enabled, setEnabled] = useState<Provider[]>([])
  const [returnHash] = useState(() => hash.startsWith('#signin') ? hash : '')
  const [busy, setBusy] = useState(!!returnHash)
  const [problem, setProblem] = useState('')
  const [connection, setConnection] = useState<Connection | null>(null)
  const [challenge, setChallenge] = useState('')
  const [code, setCode] = useState('')
  const codeInput = useRef<HTMLInputElement>(null)
  const checking = useRef(false)
  const [seconds, setSeconds] = useState(0)
  const redirect = useRef(props.context.redirect)
  const locked = busy || props.disabled

  function accept(result: Result) {
    if ('token' in result) {
      props.onLogin(result, redirect.current)
    } else if (result.step === 'trial') {
      props.onTrial(result)
    } else {
      props.onEmail(result.email)
      setConnection(result)
      // Only a completed browser exchange can start this automatic delivery.
      // No effect on mount or rerender should send a second code.
      if (result.email) void send(result.email, result.proof)
    }
  }

  const returned = useEffectEvent((result: Result, saved: SignInContext) => {
    redirect.current = saved.redirect
    props.onRestore(saved)
    setBusy(false)
    accept(result)
  })

  useEffect(() => {
    let active = true
    api.get('/v1/auth/social').then(({ data }) => {
      if (active) setEnabled(availableProviders(data?.providers))
    }).catch(() => { /* Email remains available during a provider outage. */ })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!returnHash) return
    // Defer the single-use exchange past React's development mount/unmount check.
    let abort: (() => void) | undefined
    const timer = window.setTimeout(() => {
      navigate(pathname, { replace: true })
      const failed = () => { setBusy(false); setProblem('unavailable') }
      try {
        const pending = readReturn(returnHash, pathname, sessionStorage.getItem(storageKey))
        sessionStorage.removeItem(storageKey)
        if (!pending) { failed(); return }
        abort = sessionBoundTask(
          async signal => (await api.post<Result>('/v1/auth/social/finish', pending.body, { signal })).data,
          data => returned(data, pending.context),
          err => { setBusy(false); setProblem(signInProblem(err)) },
        )
      } catch { failed() }
    }, 0)
    return () => { clearTimeout(timer); abort?.() }
  }, [returnHash, pathname, navigate])

  useEffect(() => {
    if (!seconds) return
    const timer = setTimeout(() => setSeconds(s => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [seconds])

  // Move focus only after the visitor requests a code, including when a new one is sent.
  useEffect(() => {
    if (challenge) codeInput.current?.focus()
  }, [challenge])

  async function begin(provider: Provider) {
    setBusy(true)
    setProblem('')
    props.clearError()
    try {
      const { data } = await api.post('/v1/auth/social/' + provider + '/start', { path: pathname })
      sessionStorage.setItem(storageKey, JSON.stringify({ ...props.context, flow: data.flow, path: pathname }))
      window.location.assign(data.url)
    } catch (error) {
      setProblem(signInProblem(error))
      setBusy(false)
    }
  }

  async function send(email: string, proof?: string) {
    props.clearError()
    setBusy(true)
    setProblem('')
    try {
      const { data } = await api.post('/v1/auth/email-code', { email, proof })
      setChallenge(data.challenge)
      setSeconds(60)
      setCode('')
    } catch (error) {
      setProblem(signInProblem(error))
    } finally { setBusy(false) }
  }

  async function verify(digits: string) {
    if (digits.length !== 6 || locked || checking.current) return
    checking.current = true
    setBusy(true)
    setProblem('')
    try {
      const { data } = await api.post<Result>('/v1/auth/email-code/verify', { challenge, code: digits })
      accept(data)
    } catch (error) {
      setProblem(signInProblem(error))
      setCode('')
      codeInput.current?.focus()
    } finally {
      checking.current = false
      setBusy(false)
    }
  }

  function back() {
    setProblem('')
    setConnection(null)
    setChallenge('')
    setCode('')
    setSeconds(0)
  }

  const alert = problem && <p role="alert" className="mb-3 text-sm text-red-300">{t('auth.quick.' + problem)}</p>
  const goBack = <button type="button" disabled={locked} onClick={back} className={link}>
    <ArrowLeft size={16} aria-hidden />{t('auth.quick.back')}
  </button>

  if (challenge) return (
    <div className="text-center">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-blue-500/15 text-blue-300">
        <MailCheck size={24} aria-hidden />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-white">{t('auth.quick.check')}</h1>
      <p id="signin-destination" className="mt-2 text-sm text-slate-300">
        {connection ? t('auth.quick.linkSent', { provider: providerNames[connection.provider] }) : t('auth.quick.sent')}
        <strong className="mt-1 block font-medium text-white [overflow-wrap:anywhere]">{props.email}</strong>
      </p>
      <label htmlFor="signin-code" className="sr-only">{t('auth.quick.code')}</label>
      <input id="signin-code" ref={codeInput} autoComplete="one-time-code" inputMode="numeric"
        aria-describedby="signin-destination signin-hint" aria-invalid={problem === 'invalid' || undefined}
        className={field + ' mt-5 mb-3 text-center text-2xl font-semibold tracking-[0.32em] tabular-nums indent-[0.32em]'}
        placeholder="······" readOnly={locked} value={code}
        onChange={event => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 6)
          setCode(digits)
          if (problem === 'invalid') setProblem('')
          if (digits.length === 6) void verify(digits)
        }} />
      {alert}
      <p id="signin-hint" role="status" className="text-sm text-slate-400">
        {busy ? t('auth.quick.working') : t('auth.quick.automatic')}
      </p>
      <button type="button" disabled={locked || seconds > 0} onClick={() => void send(props.email, connection?.proof)}
        className={link + ' mt-3'}>
        {seconds ? t('auth.verify.resend_in', { seconds }) : t('auth.verify.resend')}
      </button>
      {goBack}
    </div>
  )
  if (busy && returnHash) {
    return <p role="status" className="py-5 text-center text-sm text-slate-200">{t('auth.sso.loading', 'Signing you in…')}</p>
  }

  const password = props.passwordMode && !connection
  const emailId = props.registering ? 'trial-email' : 'signin-email'
  return <>
    {props.heading}
    {alert}
    {!connection && <ProviderButtons enabled={enabled} disabled={locked} begin={begin} />}
    {password ? props.children : (
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault()
        if (!locked) void send(props.email, connection?.proof)
      }}>
        {connection && <p role="status" className="text-sm text-slate-300">
          {busy ? t('auth.quick.working') : t('auth.quick.connect', { provider: providerNames[connection.provider] })}
        </p>}
        <div>
          <label htmlFor={emailId} className="mb-1.5 block text-sm font-medium text-slate-200">{t('auth.login.email')}</label>
          <input id={emailId} required name="email" type="email" autoComplete="email" inputMode="email" maxLength={191}
            value={props.email} disabled={locked} placeholder={t('auth.common.email_placeholder', 'you@company.com')}
            onChange={event => props.onEmail(event.target.value.trim().toLowerCase())} className={field + ' text-base sm:text-sm'} />
        </div>
        <button type="submit" className={submit} disabled={locked}>
          <Mail size={17} aria-hidden />{busy ? t('auth.quick.working') : t('auth.quick.send')}
        </button>
      </form>
    )}
    {connection ? goBack : <>
      <button type="button" disabled={locked} onClick={() => {
        props.clearError()
        setProblem('')
        props.onPasswordMode(!password)
      }} className={link + ' mt-1.5'}>
        {password ? <Mail size={16} aria-hidden /> : <KeyRound size={16} aria-hidden />}
        {password ? t('auth.quick.use') : t('auth.quick.password')}
      </button>
      {props.footer}
    </>}
  </>
}

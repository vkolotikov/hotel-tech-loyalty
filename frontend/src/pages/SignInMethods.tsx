import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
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
  children: ReactNode
}

const focus = ' focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300'
const submit = 'min-h-11 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-on-fill hover:bg-blue-700 disabled:opacity-60' + focus
const field = 'w-full rounded-lg border border-white/20 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white' + focus

export function ProviderButtons({ enabled, disabled, begin }: {
  enabled: Provider[]; disabled: boolean; begin: (provider: Provider) => void
}) {
  const { t } = useTranslation()
  if (!enabled.length) return null
  return <>
    <div className="grid gap-2.5">
      {enabled.map(provider => (
        <button key={provider} type="button" disabled={disabled} onClick={() => begin(provider)}
          className={'relative flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-200 bg-on-fill px-10 py-2 text-sm font-medium text-slate-950 hover:bg-slate-100 motion-safe:transition-colors disabled:opacity-60' + focus}>
          <img alt="" src={logos[provider]} width="19" height="19" className="absolute left-4 size-[19px] object-contain" />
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
  const [emailMode, setEmailMode] = useState(false)
  const [challenge, setChallenge] = useState('')
  const [code, setCode] = useState('')
  const [offer, setOffer] = useState<TrialProof | null>(null)
  const [seconds, setSeconds] = useState(0)
  const redirect = useRef(props.context.redirect)
  const locked = busy || props.disabled

  function accept(result: Result) {
    if ('token' in result) {
      props.onLogin(result, redirect.current)
    } else if (result.step === 'trial') {
      if (props.registering) props.onTrial(result)
      else setOffer(result)
    } else {
      props.onEmail(result.email)
      setConnection(result)
      setEmailMode(true)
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

  async function send() {
    setBusy(true)
    setProblem('')
    try {
      const { data } = await api.post('/v1/auth/email-code', { email: props.email, proof: connection?.proof })
      setChallenge(data.challenge)
      setSeconds(60)
      setCode('')
    } catch (error) {
      setProblem(signInProblem(error))
    } finally { setBusy(false) }
  }

  async function verify() {
    setBusy(true)
    setProblem('')
    try {
      const { data } = await api.post<Result>('/v1/auth/email-code/verify', { challenge, code })
      accept(data)
    } catch (error) {
      setProblem(signInProblem(error))
      setCode('')
    } finally { setBusy(false) }
  }

  function back() {
    setOffer(null)
    setProblem('')
    setConnection(null)
    setEmailMode(false)
    setChallenge('')
    setCode('')
  }

  if (busy && !emailMode) return <p role="status" className="py-5 text-center text-sm text-slate-200">{t('auth.sso.loading', 'Signing you in…')}</p>
  return <>
    {problem && <p role="alert" className="mb-4 text-sm text-red-300">{t('auth.quick.' + problem)}</p>}
    {offer ? (
      <div className="space-y-4">
        <p className="break-words text-sm text-slate-200">{t('auth.quick.new', { email: offer.email })}</p>
        <button type="button" onClick={() => props.onTrial(offer)} className={submit}>{t('auth.quick.trial')}</button>
      </div>
    ) : emailMode ? (
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!locked) void (challenge ? verify() : send()) }}>
        {connection && !challenge && <p className="text-sm text-slate-200">{t('auth.quick.connect', { provider: providerNames[connection.provider] })}</p>}
        {challenge ? <>
          <p role="status" className="break-words text-sm text-slate-200">{t('auth.quick.sent', { email: props.email })}</p>
          <label className="block text-sm text-slate-200">
            {t('auth.quick.code')}
            <input autoFocus required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
              className={field + ' mt-1.5 text-center text-xl tracking-[0.35em] tabular-nums'} value={code}
              onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
          </label>
        </> : (
          <label className="block text-sm text-slate-200">
            {t('auth.login.email')}
            <input autoFocus required name="email" type="email" autoComplete="email" maxLength={191} value={props.email} disabled={busy}
              onChange={event => props.onEmail(event.target.value.trim().toLowerCase())} className={field + ' mt-1.5'} />
          </label>
        )}
        <button type="submit" className={submit} disabled={locked || (!!challenge && code.length !== 6)}>
          {busy ? t('auth.quick.working') : challenge ? t('auth.quick.confirm') : t('auth.quick.send')}
        </button>
        {challenge && <button type="button" disabled={locked || seconds > 0} onClick={send}
          className={'w-full text-center text-sm text-blue-300 hover:text-white disabled:text-slate-400' + focus}>
          {seconds ? t('auth.verify.resend_in', { seconds }) : t('auth.verify.resend')}
        </button>}
      </form>
    ) : <>
      <ProviderButtons enabled={enabled} disabled={locked} begin={begin} />
      {props.children}
      <button type="button" disabled={locked} onClick={() => { props.clearError(); setProblem(''); setEmailMode(true) }}
        className={'mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium text-blue-300 hover:bg-white/5 hover:text-white' + focus}>
        {t('auth.quick.use')}
      </button>
    </>}
    {(emailMode || offer) && <button type="button" disabled={busy} onClick={back}
      className={'mx-auto mt-3 flex min-h-10 items-center gap-2 text-sm text-slate-300 hover:text-white' + focus}>
      <ArrowLeft size={15} aria-hidden />{t('auth.quick.back')}
    </button>}
  </>
}

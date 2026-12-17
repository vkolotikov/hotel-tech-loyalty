import { useEffect, useState } from 'react'
import { PAYMENT_READINGS } from './accountProducts'

export type Confirmation = 'checking' | 'pending' | 'saved' | 'active' | 'canceled' | null
export type Receipt = { status?: string | null; reference?: string | null }

export function checkoutResult(reference: string | null, receipt?: Receipt | null): Confirmation {
  if (!reference || receipt?.reference !== reference) return 'pending'
  if (receipt.status === 'TRIALING') return 'saved'
  return receipt.status === 'ACTIVE' ? 'active' : 'pending'
}

// A return URL only starts verification. Only the matching provider-linked contract can finish it.
export function useCheckoutConfirmation(read: () => Promise<Receipt | null>, enabled = true) {
  const [params] = useState(() => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search))
  const [result, setResult] = useState<Confirmation>(() =>
    params.get('success') === '1' ? 'checking' : params.get('canceled') === '1' ? 'canceled' : null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled || result === null) return
    if (result === 'active' || result === 'saved' || result === 'canceled') {
      const url = new URL(window.location.href)
      for (const key of ['success', 'canceled', 'checkout_ref']) url.searchParams.delete(key)
      window.history.replaceState(window.history.state, '', url.href)
      return
    }
    if (result !== 'checking') return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async (index: number) => {
      const receipt = await read().catch(() => null)
      if (disposed) return
      const next = checkoutResult(params.get('checkout_ref'), receipt)
      if (next !== 'pending' || index + 1 >= PAYMENT_READINGS.length) {
        setResult(next)
        return
      }
      timer = setTimeout(() => { void poll(index + 1) }, PAYMENT_READINGS[index + 1])
    }
    timer = setTimeout(() => { void poll(0) }, 0)
    return () => { disposed = true; clearTimeout(timer) }
  }, [params, enabled, read, result, attempt])

  return {
    result,
    waiting: result === 'checking' || result === 'pending',
    retry: () => { setResult('checking'); setAttempt(n => n + 1) },
  }
}

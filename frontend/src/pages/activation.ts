/**
 * The decisions of the activation page (/activate), pure so they are tested without a browser.
 *
 * Two different emails lead here, and each has its own endpoint (2026-12-02):
 *
 * - A teammate's invitation from Team carries `email` and a six-digit `code`: POST /v1/auth/claim.
 * - Billing's "set your password" email (a user or a company's owner added there) carries `email` and a long
 *   `token`: POST /v1/auth/activate, which sets the password at billing and signs the person in here.
 *
 * The page used to send both to /v1/auth/claim, whose code must be six characters: every billing link was refused
 * with "The code field must be 6 characters." however often it was tried.
 */
export type ActivationLink =
  | { kind: 'invitation'; email: string; code: string }
  | { kind: 'account'; email: string; token: string }
  | { kind: 'incomplete' }

const SIX_DIGITS = /^\d{6}$/

/** What the link carries. Old invitation emails named the code `token`, so the value decides, not the name. */
export function readActivationLink(params: URLSearchParams): ActivationLink {
  const email = (params.get('email') ?? '').trim()
  const secret = (params.get('code') || params.get('token') || '').trim()
  if (!email || !secret) return { kind: 'incomplete' }
  return SIX_DIGITS.test(secret) ? { kind: 'invitation', email, code: secret } : { kind: 'account', email, token: secret }
}

/** The request that activates the account the link is for. */
export function activationRequest(
  link: Exclude<ActivationLink, { kind: 'incomplete' }>,
  password: string,
  confirm: string,
): { url: string; body: Record<string, string> } {
  return link.kind === 'invitation'
    ? { url: '/v1/auth/claim', body: { email: link.email, code: link.code, password, password_confirmation: confirm } }
    : { url: '/v1/auth/activate', body: { email: link.email, token: link.token, password } }
}

export const ACTIVATION_WORDS = {
  incomplete: 'This activation link is missing required information. Please open the link from your invitation email.',
  short: 'Password must be at least 8 characters.',
  mismatch: 'Passwords do not match.',
  stale: 'This invitation link is no longer valid: it has expired or was already used. Ask your administrator to send the invitation again. If you already set your password, sign in instead.',
  locked: 'Too many tries with a link that is no longer valid. Ask your administrator to send the invitation again, then open the newest email.',
  slow: 'Too many tries in a short time. Please wait a minute and try again.',
  failed: 'Could not activate your account. Please try again in a moment.',
} as const

/** What stops the form before anything is sent, or null. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < 8) return ACTIVATION_WORDS.short
  if (password !== confirm) return ACTIVATION_WORDS.mismatch
  return null
}

interface Refusal {
  response?: { status?: number; data?: { error?: unknown; message?: unknown; errors?: Record<string, unknown> } }
}

/**
 * The sentence for a refused activation. A code or token that no longer works is said in words the person can act
 * on (the page has no "send me a new code" of its own: only an administrator can send the invitation again).
 */
export function activationError(link: ActivationLink, err: unknown): string {
  const response = (err as Refusal | null | undefined)?.response
  const data = response?.data
  if (response?.status === 429) return ACTIVATION_WORDS.slow

  const refusedCode = Array.isArray(data?.errors?.code) ? String(data.errors.code[0] ?? '') : ''
  if (refusedCode) return /too many/i.test(refusedCode) ? ACTIVATION_WORDS.locked : ACTIVATION_WORDS.stale
  // Billing answers a dead token with 400 ("Invalid or expired reset link."): the same advice applies.
  if (link.kind === 'account' && (response?.status === 400 || response?.status === 404)) return ACTIVATION_WORDS.stale

  const said = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : ''
  return said || ACTIVATION_WORDS.failed
}

import { failureOf } from '../lib/api'

/**
 * The mailbox a brand's customer email is read from (the server's MailConnections, `crm/mail-connection`). Whether
 * this organisation may connect one, which mailboxes the mail service offers and what a save may name are the
 * server's; the card only decides what it shows, what it sends and which sentence a refusal gets.
 */
export type Mailbox = {
  address: string
  enabled: boolean
  /** The mailbox a connection that names none is read from, where the mail service says which that is. */
  default?: boolean
  last_synced_at: string | null
}

export type Connection = {
  driver: string
  /** The address that is read; null is the mail service's own default mailbox. */
  mailbox: string | null
  /** The address being read: the one named, or the default's where the service says which that is. */
  address?: string | null
  is_active: boolean
  last_synced_at: string | null
  /** Whether the service still offers the named mailbox; null when that cannot be told. */
  offered: boolean | null
  updated_at: string | null
}

export type MailConnection = {
  brand: { id: number; name: string }
  can_connect: boolean
  connection: Connection | null
  /** The service's mailboxes, for a manager to choose from; empty for everyone else. */
  mailboxes: Mailbox[]
  /** Whether the service could list its mailboxes at all. */
  mailboxes_listed: boolean
}

/** What the form holds: `mailbox` is the list's value, '' for the service's default mailbox. */
export type Draft = { mailbox: string; is_active: boolean }

export type ConnectionState = 'unavailable' | 'none' | 'off' | 'connected'

/** The brand's mailbox in one word: the organisation may not connect one, none yet, switched off, or read. */
export function stateOf(answer: Pick<MailConnection, 'can_connect' | 'connection'>): ConnectionState {
  if (!answer.can_connect) return 'unavailable'
  if (!answer.connection) return 'none'
  return answer.connection.is_active ? 'connected' : 'off'
}

/** The form as saved; a brand with no connection starts on the default mailbox, switched on. */
export function draftOf(answer: Pick<MailConnection, 'connection'>): Draft {
  return { mailbox: answer.connection?.mailbox ?? '', is_active: answer.connection?.is_active ?? true }
}

/**
 * The list's choices: the default mailbox, the mailboxes the service offers, and the saved one when the service no
 * longer offers it (`offered: false`), so the form still shows what is saved.
 */
export function choices(answer: Pick<MailConnection, 'connection' | 'mailboxes'>): { value: string; offered: boolean }[] {
  const offered = answer.mailboxes.filter(box => box.enabled).map(box => box.address)
  const saved = answer.connection?.mailbox ?? null
  return [
    { value: '', offered: true },
    ...offered.map(value => ({ value, offered: true })),
    ...(saved !== null && !offered.includes(saved) ? [{ value: saved, offered: false }] : []),
  ]
}

/** The address of the service's default mailbox, where it marks one of the mailboxes it lists; else null. */
export function defaultAddress(answer: Pick<MailConnection, 'mailboxes'>): string | null {
  const marked = answer.mailboxes.filter(box => box.enabled && box.default === true)
  return marked.length === 1 ? marked[0].address : null
}

/** Whether the form differs from what is saved. A brand with no connection always has something to save: connecting. */
export function isDirty(draft: Draft, answer: Pick<MailConnection, 'connection'>): boolean {
  const saved = draftOf(answer)
  return !answer.connection || draft.mailbox !== saved.mailbox || draft.is_active !== saved.is_active
}

/** What a save sends: the address, or null for the service's default mailbox. */
export function payload(draft: Draft): { mailbox: string | null; is_active: boolean } {
  return { mailbox: draft.mailbox.trim() === '' ? null : draft.mailbox.trim(), is_active: draft.is_active }
}

/** The server's refusals of a connection (`mailbox_<reason>`), each with its own sentence. */
export const CONNECTION_ERRORS = ['not_available', 'list_unavailable', 'not_listed'] as const

/** The i18n key for a refused connection, or null when the failure is not about the mailbox itself. */
export function connectionErrorKey(error: unknown): string | null {
  const { code } = failureOf(error)
  const reason = code.replace(/^mailbox_/, '')
  return code.startsWith('mailbox_') && (CONNECTION_ERRORS as readonly string[]).includes(reason) ? `crm.mail.connection.errors.${reason}` : null
}

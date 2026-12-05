import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  CONNECTION_ERRORS, choices, connectionErrorKey, defaultAddress, draftOf, isDirty, payload, stateOf, type Connection, type MailConnection,
} from './mailConnectionLogic'

const connection = (over: Partial<Connection> = {}): Connection => ({
  driver: 'bridge', mailbox: 'sales@first.example.test', is_active: true, last_synced_at: '2026-11-04T09:30:00Z', offered: true, updated_at: null, ...over,
})
const answer = (over: Partial<MailConnection> = {}): MailConnection => ({
  brand: { id: 1, name: 'Studio' }, can_connect: true, connection: null, mailboxes_listed: true,
  mailboxes: [{ address: 'sales@first.example.test', enabled: true, last_synced_at: null }, { address: 'hello@second.example.test', enabled: true, last_synced_at: null },
    { address: 'old@first.example.test', enabled: false, last_synced_at: null }],
  ...over,
})
const refused = (code: string, status = 422) => ({ response: { status, data: { error: code } } })

describe('a brand\'s mailbox connection', () => {
  it('says in one word how the brand\'s mailbox stands', () => {
    expect(stateOf(answer({ can_connect: false }))).toBe('unavailable')
    // An organisation that may not connect one is told only that, whatever else the answer holds.
    expect(stateOf(answer({ can_connect: false, connection: connection() }))).toBe('unavailable')
    expect(stateOf(answer())).toBe('none')
    expect(stateOf(answer({ connection: connection({ is_active: false }) }))).toBe('off')
    expect(stateOf(answer({ connection: connection() }))).toBe('connected')
  })

  it('starts a brand with no connection on the default mailbox, switched on, and otherwise on what is saved', () => {
    expect(draftOf(answer())).toEqual({ mailbox: '', is_active: true })
    expect(draftOf(answer({ connection: connection({ mailbox: null, is_active: false }) }))).toEqual({ mailbox: '', is_active: false })
    expect(draftOf(answer({ connection: connection() }))).toEqual({ mailbox: 'sales@first.example.test', is_active: true })
  })

  it('offers the default mailbox and the ones the service offers, and keeps a saved one it no longer offers in sight', () => {
    expect(choices(answer())).toEqual([{ value: '', offered: true }, { value: 'sales@first.example.test', offered: true }, { value: 'hello@second.example.test', offered: true }])
    expect(choices(answer({ connection: connection({ mailbox: 'old@first.example.test', offered: false }) })).at(-1)).toEqual({ value: 'old@first.example.test', offered: false })
    expect(choices(answer({ connection: connection() }))).toHaveLength(3)
    // A service that lists nothing offers its default mailbox alone, beside what is saved.
    expect(choices(answer({ mailboxes: [], mailboxes_listed: false }))).toEqual([{ value: '', offered: true }])
    expect(choices(answer({ mailboxes: [], mailboxes_listed: false, connection: connection() }))).toEqual([{ value: '', offered: true }, { value: 'sales@first.example.test', offered: false }])
  })

  it('names the default mailbox by its address only where the service marks one that is switched on', () => {
    const marked = (over: object = {}) => answer({ mailboxes: [{ address: 'sales@first.example.test', enabled: true, default: true, last_synced_at: null, ...over },
      { address: 'hello@second.example.test', enabled: true, default: false, last_synced_at: null }] })
    expect(defaultAddress(marked())).toBe('sales@first.example.test')
    // A service that marks none (an older one), one whose default is switched off, and one that lists nothing.
    expect(defaultAddress(answer())).toBeNull()
    expect(defaultAddress(marked({ enabled: false }))).toBeNull()
    expect(defaultAddress(answer({ mailboxes: [], mailboxes_listed: false }))).toBeNull()
  })

  it('has something to save for a brand with no connection, and afterwards only for a change', () => {
    expect(isDirty({ mailbox: '', is_active: true }, answer())).toBe(true)
    const saved = answer({ connection: connection() })
    expect(isDirty(draftOf(saved), saved)).toBe(false)
    expect(isDirty({ ...draftOf(saved), is_active: false }, saved)).toBe(true)
    expect(isDirty({ ...draftOf(saved), mailbox: '' }, saved)).toBe(true)
  })

  it('sends the address, or nothing for the default mailbox', () => {
    expect(payload({ mailbox: '', is_active: true })).toEqual({ mailbox: null, is_active: true })
    expect(payload({ mailbox: ' hello@second.example.test ', is_active: false })).toEqual({ mailbox: 'hello@second.example.test', is_active: false })
  })

  it('gives each of the server\'s refusals its own sentence, in all five languages', () => {
    expect(connectionErrorKey(refused('mailbox_not_listed'))).toBe('crm.mail.connection.errors.not_listed')
    expect(connectionErrorKey(refused('mailbox_list_unavailable'))).toBe('crm.mail.connection.errors.list_unavailable')
    expect(connectionErrorKey(refused('mailbox_not_available', 403))).toBe('crm.mail.connection.errors.not_available')
    expect(connectionErrorKey(refused('manager_only', 403))).toBeNull()
    expect(connectionErrorKey(refused('not_listed'))).toBeNull()
    expect(connectionErrorKey(refused('mailbox_something_else'))).toBeNull()
    for (const lang of ['en', 'de', 'fr', 'es', 'ru']) {
      const bundle = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../i18n/mail.${lang}.json`), 'utf8'))
      for (const reason of CONNECTION_ERRORS) {
        expect(bundle.connection.errors[reason], `${lang}: ${reason}`).toEqual(expect.any(String))
      }
    }
  })
})

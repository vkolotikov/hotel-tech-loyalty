import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { brandParam } from '../lib/brand'
import { MailConnectionCard } from './MailConnectionCard'
import type { Connection, MailConnection } from './mailConnectionLogic'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown> | string) => args && typeof args === 'object' ? `${key} ${Object.values(args).join('/')}` : key,
    i18n: { language: 'en' },
  }),
}))

const FIRST = 'sales@first.example.test'
const SECOND = 'hello@second.example.test'

const connection = (over: Partial<Connection> = {}): Connection => ({
  driver: 'bridge', mailbox: FIRST, is_active: true, last_synced_at: '2026-11-04T09:30:00Z', offered: true, updated_at: '2026-11-04T08:00:00Z', ...over,
})

function render(canEdit: boolean, over: Partial<MailConnection> = {}) {
  const answer: MailConnection = {
    brand: { id: 1, name: 'Studio' }, can_connect: true, connection: null, mailboxes_listed: true,
    mailboxes: canEdit ? [{ address: FIRST, enabled: true, last_synced_at: '2026-11-04T09:30:00Z' }, { address: SECOND, enabled: true, last_synced_at: null },
      { address: 'old@first.example.test', enabled: false, last_synced_at: null }] : [],
    ...over,
  }
  const client = new QueryClient()
  client.setQueryData<MailConnection>(['crm', 'mail-connection', brandParam(), null], answer)
  return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><MailConnectionCard canEdit={canEdit} zone="Europe/Riga" /></MemoryRouter></QueryClientProvider>)
}

/** Anything that changes the connection: the list, the switch, Save, Disconnect (the card's (i) is a button too, and is not one). */
const CONTROL = /<(?:select|form|input)\b|<button[^>]*type="submit"|crm\.mail\.connection\.(?:connect|disconnect)\b/

/** The mailbox the list shows as chosen ('' is the service's default). */
function chosen(html: string): string | undefined {
  const select = /<select[^>]*>(.*?)<\/select>/s.exec(html)?.[1]
  return select ? /<option[^>]*value="([^"]*)"[^>]*selected=""/.exec(select)?.[1] : undefined
}

describe('the mailbox card', () => {
  it('tells an organisation that may not use the mail service one sentence, and nothing else', () => {
    for (const canEdit of [true, false]) {
      const html = render(canEdit, { can_connect: false, mailboxes: [], mailboxes_listed: false })
      expect(html).toContain('crm.mail.connection.title')
      expect(html).toContain('crm.mail.connection.unavailable')
      expect(html).not.toMatch(CONTROL)
      expect(html).not.toContain('crm.mail.connection.state.')
      expect(html).not.toContain('crm.mail.connection.read_only')
    }
  })

  it('lets a manager connect a brand that has no mailbox, to the default one or one the service offers', () => {
    const html = render(true)
    expect(html).toContain('crm.mail.connection.state.none')
    expect(html).toContain('crm.mail.connection.none_line')
    expect(chosen(html)).toBe('')
    expect(html).toContain('>crm.mail.connection.default_mailbox</option>')
    expect(html).toContain(`<option value="${FIRST}">${FIRST}</option>`)
    expect(html).toContain(`<option value="${SECOND}">${SECOND}</option>`)
    // A mailbox the service lists as switched off is not offered.
    expect(html).not.toContain('old@first.example.test')
    // Connecting is itself something to save: the button is not waiting for a change.
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>crm\.mail\.connection\.connect<\/button>/)
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>crm\.mail\.connection\.connect<\/button>/)
    expect(html).toMatch(/<input[^>]*role="switch"[^>]*checked=""/)
    expect(html).not.toContain('crm.mail.connection.disconnect')
    expect(html).not.toContain('crm.mail.connection.last_sync')
    expect(html).not.toContain('crm.mail.connection.list_unavailable')
  })

  it('shows a connected mailbox with its last sync in the venue\'s time, and waits for a change before it saves', () => {
    const html = render(true, { connection: connection() })
    expect(html).toContain('crm.mail.connection.state.connected')
    expect(html).toContain(`>${FIRST}</span>`)
    // 09:30 UTC is 11:30 in Riga in November.
    expect(html).toMatch(/crm\.mail\.connection\.last_sync [^<]*11:30/)
    expect(chosen(html)).toBe(FIRST)
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>crm\.common\.save<\/button>/)
    expect(html).toContain('crm.mail.connection.disconnect')
    expect(html).not.toContain('crm.mail.connection.not_offered')
    expect(html).not.toContain('crm.mail.connection.read_only')
    // The default mailbox is named in words, never as an empty address.
    const byDefault = render(true, { connection: connection({ mailbox: null, offered: null, last_synced_at: null }) })
    expect(byDefault).toContain('>crm.mail.connection.default_mailbox</span>')
    expect(chosen(byDefault)).toBe('')
    expect(byDefault).not.toContain('crm.mail.connection.last_sync')
    // Where the service marks its default, the list says which address that is, and everyone sees the address read.
    const marked = [{ address: FIRST, enabled: true, default: true, last_synced_at: null }, { address: SECOND, enabled: true, default: false, last_synced_at: null }]
    const named = render(true, { connection: connection({ mailbox: null, address: FIRST, offered: null }), mailboxes: marked })
    expect(named).toContain(`>${FIRST}</span>`)
    expect(named).toContain(`<option value="" selected="">crm.mail.connection.default_mailbox_named ${FIRST}</option>`)
    expect(chosen(named)).toBe('')
    expect(render(false, { connection: connection({ mailbox: null, address: FIRST, offered: null }) })).toContain(`>${FIRST}</span>`)
  })

  it('says when a connection is switched off, no longer offered, or the service\'s list cannot be read', () => {
    const off = render(true, { connection: connection({ is_active: false }) })
    expect(off).toContain('crm.mail.connection.state.off')
    expect(off).not.toMatch(/<input[^>]*role="switch"[^>]*checked=""/)
    const gone = render(true, { connection: connection({ mailbox: 'old@first.example.test', offered: false, last_synced_at: null }) })
    expect(gone).toContain('crm.mail.connection.not_offered<')
    expect(gone).toContain('crm.mail.connection.not_offered_mark old@first.example.test')
    expect(chosen(gone)).toBe('old@first.example.test')
    const unlisted = render(true, { connection: connection({ mailbox: null, offered: null, last_synced_at: null }), mailboxes: [], mailboxes_listed: false })
    expect(unlisted).toContain('crm.mail.connection.list_unavailable')
    expect(unlisted.match(/<option/g)).toHaveLength(1)
  })

  it('shows staff the state without a way to change it', () => {
    const html = render(false, { connection: connection() })
    expect(html).toContain('crm.mail.connection.state.connected')
    expect(html).toContain(`>${FIRST}</span>`)
    expect(html).toContain('crm.mail.connection.last_sync')
    expect(html).toContain('crm.mail.connection.read_only')
    expect(html).not.toMatch(CONTROL)
    expect(render(false)).toContain('crm.mail.connection.none_line')
  })

  it('is the last part of the business section, a manager\'s to change, and calls only its own endpoint', () => {
    const section = fs.readFileSync(path.resolve(__dirname, '../settings/BusinessSection.tsx'), 'utf8')
    expect(section).toMatch(/\{part === 'email' && <EmailSettingsCard[^\n]*\n[^\n]*EmailLessonsCard[^\n]*\n\s*\{part === 'mailbox' && <MailConnectionCard canEdit=\{canEdit\} zone=\{zone\} \/>\}/)
    const page = fs.readFileSync(path.resolve(__dirname, '../settings/SettingsPage.tsx'), 'utf8')
    expect(page).toMatch(/<BusinessSection canEdit=\{can\.manage_integrations === true\} zone=\{boot\.venue\.timezone\} \/>/)
    const card = fs.readFileSync(path.resolve(__dirname, 'MailConnectionCard.tsx'), 'utf8')
    expect([...card.matchAll(/(?:get|send)<MailConnection>\((?:'put', )?`([^`$]+)/g)].map(match => match[1])).toEqual(['crm/mail-connection', 'crm/mail-connection', 'crm/mail-connection'])
  })
})

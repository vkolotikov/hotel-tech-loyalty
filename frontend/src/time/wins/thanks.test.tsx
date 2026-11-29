import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '../i18n/wins.en.json'
import type { ThanksAnswer } from '../lib/types'
import { ThanksDialog, ThanksView } from './ThanksCard'
import { EMPTY_FORM, REASONS, canSend, isReason, noThanks, reasonsOf, sayBody, thankable } from './thanksLogic'
import { REASON_WORDS } from './words'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en-GB' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const answer = (extra: Partial<ThanksAnswer> = {}): ThanksAnswer => ({
  on: true, today: '2026-11-06', reasons: ['help', 'quality', 'speed', 'idea', 'teamwork'], limit: 3, note_max: 200, left: 2,
  received: [
    { id: 9, from: { person: 'u9', name: 'Boris Ozols', buddy: 'bolt' }, reason: 'help', note: 'Covered my rooms on Tuesday', on: '2026-11-05' },
    { id: 7, from: { person: 'u5', name: 'Clara Liepa', buddy: null }, reason: 'quality', note: null, on: '2026-11-03' },
    { id: 4, from: null, reason: 'night_shift', note: null, on: '2026-10-30' },
  ],
  given: [{ id: 12, to: { person: 'u5', name: 'Clara Liepa' }, reason: 'idea', note: null }],
  people: [{ user_id: 9, name: 'Boris Ozols', buddy: 'bolt', thanked: false }, { user_id: 5, name: 'Clara Liepa', buddy: null, thanked: true }, { user_id: 6, name: 'Dainis Kalns', thanked: false }],
  ...extra,
})

const render = (element: ReactElement) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>{element}</MemoryRouter></QueryClientProvider>,
)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('what the thanks card offers', () => {
  it('offers the colleagues not thanked yet today, and the server’s own reasons', () => {
    expect(thankable(answer()).map(p => p.name)).toEqual(['Boris Ozols', 'Dainis Kalns'])
    expect(reasonsOf(answer())).toEqual(['help', 'quality', 'speed', 'idea', 'teamwork'])
    expect([reasonsOf(undefined), thankable(undefined)]).toEqual([[], []])
    expect(REASONS).toEqual(['help', 'quality', 'speed', 'idea', 'teamwork'])
    expect([isReason('idea'), isReason('night_shift')]).toEqual([true, false])
  })

  it('says why thanks cannot be said now: the day’s limit, everyone thanked, or nobody to thank', () => {
    expect(noThanks(answer())).toBeNull()
    expect(noThanks(answer({ left: 0 }))).toBe('limit')
    expect(noThanks(answer({ people: answer().people!.map(p => ({ ...p, thanked: true })) }))).toBe('everyone')
    expect([noThanks(answer({ people: [] })), noThanks(undefined)]).toEqual(['nobody', 'nobody'])
  })

  it('sends a form with a colleague who can be thanked, a reason there is, and a note that fits', () => {
    const form = { to: 9, reason: 'help', note: '' }
    expect(canSend(form, answer())).toBe(true)
    expect(canSend(EMPTY_FORM, answer())).toBe(false)
    expect(canSend({ ...form, to: 5 }, answer())).toBe(false)       // thanked today already
    expect(canSend({ ...form, to: 77 }, answer())).toBe(false)      // not on the team
    expect(canSend({ ...form, reason: 'money' }, answer())).toBe(false)
    expect(canSend({ ...form, note: 'x'.repeat(201) }, answer())).toBe(false)
    expect(canSend(form, undefined)).toBe(false)
    expect(sayBody(form)).toEqual({ to: 9, reason: 'help' })
    expect(sayBody({ ...form, note: '  Thanks for\n the  help ' })).toEqual({ to: 9, reason: 'help', note: 'Thanks for the help' })
  })
})

describe('the thanks card', () => {
  it('lists what colleagues said — who, what for, the note, the day — the newest first', () => {
    const html = render(<ThanksView answer={answer()} onSay={() => {}} />)
    const words = text(html)
    expect([...html.matchAll(/data-thanks="(\d+)"/g)].map(m => m[1])).toEqual(['9', '7', '4'])
    expect(words).toMatch(/Boris Ozols Helped me out .*Covered my rooms on Tuesday/)
    expect(words).toContain('Clara Liepa Great work')
    // Someone who has left the team is not named; a reason the bundles do not know is shown by its own name.
    expect(words).toContain('A colleague night shift')
    // A character where the colleague has one to show, initials otherwise.
    expect([...html.matchAll(/width="30" height="30"[^>]*data-kind="(\w+)"[^>]*data-still="true"/g)].map(m => m[1])).toEqual(['bolt'])
    expect(words).toContain('It is worth no points')
  })

  it('shows what I said today with the way to take it back, and how many are left', () => {
    const html = render(<ThanksView answer={answer()} onSay={() => {}} />)
    expect(html).toMatch(/data-given="12"/)
    expect(html).toContain('aria-label="Take back the thanks to Clara Liepa"')
    expect(text(html)).toContain('You said today')
    expect(html).toContain('data-thanks-left="2"')
    expect(text(html)).toContain('You can say 2 more today.')
    expect(html).toMatch(/<button[^>]*data-say-thanks=""[^>]*>/)
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-say-thanks/)
  })

  it('says when there is nothing yet, and stops offering at the day’s limit', () => {
    const none = render(<ThanksView answer={answer({ received: [], given: [], left: 3 })} onSay={() => {}} />)
    expect(text(none)).toContain('No thanks yet. Be the first to say one.')
    expect(none).toContain('title="Nobody has thanked you in the last weeks yet. Be the first to thank a colleague."')
    expect(none).not.toContain('You said today')
    // How many are left is the button's tooltip and is read out; it takes no line of its own.
    expect(none).toMatch(/<button[^>]*title="You can say 3 more today\."[^>]*data-say-thanks=""|<button[^>]*data-say-thanks=""[^>]*title="You can say 3 more today\."/)
    expect(none).toMatch(/<p class="sr-only" data-thanks-left="3">You can say 3 more today\.<\/p>/)
    const full = render(<ThanksView answer={answer({ left: 0 })} onSay={() => {}} />)
    expect(text(full)).toContain('You have said thanks 3 times today. More tomorrow.')
    // Why the button is off stays in sight.
    expect(full).toMatch(/<p class="mt-3 text-xs text-a-text-2" data-thanks-left="0">/)
    expect(full).toMatch(/<button[^>]*disabled=""[^>]*data-say-thanks=""|<button[^>]*data-say-thanks=""[^>]*disabled=""/)
    expect(text(render(<ThanksView answer={answer({ people: [] })} onSay={() => {}} />))).toContain('There is no colleague with an account to thank yet.')
  })
})

describe('saying thanks', () => {
  it('offers the colleagues (the one thanked today not to be pressed), the reasons and a note', () => {
    const html = render(<ThanksDialog answer={answer()} onClose={() => {}} />)
    expect(html).toContain('role="dialog"')
    expect([...html.matchAll(/role="radio" aria-checked="false" data-to="(\d+)"( disabled="")?/g)].map(m => `${m[1]}${m[2] ? ':thanked' : ''}`)).toEqual(['9', '5:thanked', '6'])
    expect(html).toContain('title="Thanked today"')
    expect([...html.matchAll(/data-reason="(\w+)"/g)].map(m => m[1])).toEqual(['help', 'quality', 'speed', 'idea', 'teamwork'])
    for (const word of ['Helped me out', 'Great work', 'Fast and reliable', 'A good idea', 'Team spirit', 'To whom', 'What for']) expect(text(html)).toContain(word)
    expect(html).toContain('maxLength="200"')
    expect(text(html)).toContain('Only your colleague sees it. You can take it back until the day ends.')
    // Nothing chosen yet: nothing to send.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Send thanks<\/button>/)
  })
})

describe('the thanks’ default words are the English bundle’s', () => {
  it('for every reason', () => {
    for (const reason of REASONS) expect(REASON_WORDS[reason]).toBe((en.thanks.reason as Record<string, string>)[reason])
    expect(Object.keys(en.thanks.reason).sort()).toEqual([...REASONS].sort())
  })
})

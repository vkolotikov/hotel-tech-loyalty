import { describe, expect, it } from 'vitest'
import {
  MARKETS_MAX, activeFilters, addMarket, answerMarks, cleanMarkets, controlsPayload, dayOf, expiredCount, filterItems, inItsDates,
  itemCounts, itemForm, itemPayload, itemProblems, marketName, marketOptions, marketsLabel, readList, useChoices, withUseIn,
} from './knowledge'
import type { KnowledgeControls, KnowledgeItem } from './types'

/**
 * The four controls of a knowledge answer in HexaTech CRM (owner 2026-12-05, docs/crm-knowledge-controls.md): what
 * the form sends, what a row says and which answers the "Expired" chip leaves. Whether an answer is used is the
 * server's one rule; the dates' standing is its `validity`, never worked out here.
 */
const answer = (id: number, more: Partial<KnowledgeItem> = {}): KnowledgeItem => ({
  id, question: `Question ${id}`, answer: `Answer ${id}`, category_id: null, keywords: [], priority: 0, use_count: 0, is_active: true, ...more,
})
const controls: KnowledgeControls = { markets: ['DE', 'EE', 'GB', 'LV', 'US'], markets_max: 3, use_in: ['all', 'email', 'chat'] }

describe('the answers\' list, in either shape the server answers', () => {
  it('reads the list with what the form offers, and the plain list with nothing to offer', () => {
    const items = [answer(1)]
    expect(readList({ items, controls, today: '2026-12-05' })).toEqual({ items, controls, today: '2026-12-05' })
    expect(readList(items)).toEqual({ items, controls: null, today: null })
    expect(readList(undefined)).toEqual({ items: [], controls: null, today: null })
    expect(readList(null)).toEqual({ items: [], controls: null, today: null })
    expect(readList({ nonsense: true } as never)).toEqual({ items: [], controls: null, today: null })
  })
})

describe('the answer form\'s controls', () => {
  it('starts a new answer for every market and channel, not pinned and without dates', () => {
    const form = itemForm(null)
    expect([form.markets, form.use_in, form.always_in_emails, form.valid_from, form.valid_until]).toEqual([[], 'all', false, '', ''])
    expect(controlsPayload(form)).toEqual({ markets: [], use_in: 'all', always_in_emails: false, valid_from: null, valid_until: null })
    // The six fields the full admin's page sends stay their own body: the controls go beside them.
    expect(Object.keys(itemPayload(form))).toEqual(['question', 'answer', 'category_id', 'keywords', 'priority', 'is_active'])
  })

  it('reads an answer\'s controls back and sends them as the server takes them', () => {
    const form = itemForm(answer(1, { markets: ['lv', ' ee ', 'LV', 'Latvia', ''], use_in: 'email', always_in_emails: true, valid_from: '2026-11-01', valid_until: '2026-12-31' }))
    expect(form.markets).toEqual(['LV', 'EE'])
    expect(controlsPayload(form)).toEqual({ markets: ['LV', 'EE'], use_in: 'email', always_in_emails: true, valid_from: '2026-11-01', valid_until: '2026-12-31' })
    // An answer from a server that says nothing of the controls, or something else, reads as none set.
    const bare = itemForm(answer(2, { markets: null, use_in: 'sms' as never, valid_from: '05/12/2026', valid_until: null }))
    expect([bare.markets, bare.use_in, bare.always_in_emails, bare.valid_from, bare.valid_until]).toEqual([[], 'all', false, '', ''])
  })

  it('never sends an answer for the website chat alone as pinned, and unpins it when the chat is chosen', () => {
    const pinned = { ...itemForm(null), always_in_emails: true }
    expect(withUseIn(pinned, 'email')).toMatchObject({ use_in: 'email', always_in_emails: true })
    expect(withUseIn(pinned, 'chat')).toMatchObject({ use_in: 'chat', always_in_emails: false })
    expect(controlsPayload({ ...pinned, use_in: 'chat' }).always_in_emails).toBe(false)
    expect(controlsPayload({ ...pinned, use_in: 'all' }).always_in_emails).toBe(true)
  })

  it('refuses a last day before the first, and takes one day, one date alone or none', () => {
    const base = { ...itemForm(null), question: 'Q', answer: 'A' }
    expect(itemProblems({ ...base, valid_from: '2026-12-10', valid_until: '2026-12-09' })).toEqual(['dates_order'])
    expect(itemProblems({ ...base, valid_from: '2026-12-10', valid_until: '2026-12-10' })).toEqual([])
    expect(itemProblems({ ...base, valid_from: '2026-12-10' })).toEqual([])
    expect(itemProblems({ ...base, valid_until: '2026-12-09' })).toEqual([])
    expect(itemProblems(base)).toEqual([])
    // A year's end against the next year's start: days compare as dates, not as numbers of the month.
    expect(itemProblems({ ...base, valid_from: '2026-12-31', valid_until: '2027-01-01' })).toEqual([])
    // A box left half typed sends no day.
    expect(controlsPayload({ ...base, valid_from: '2026-12', valid_until: '' })).toMatchObject({ valid_from: null, valid_until: null })
  })

  it('offers the three channels it has words for, less any the server no longer lists', () => {
    expect(useChoices(null)).toEqual(['all', 'email', 'chat'])
    expect(useChoices(controls)).toEqual(['all', 'email', 'chat'])
    expect(useChoices({ ...controls, use_in: ['chat', 'all', 'sms' as never] })).toEqual(['all', 'chat'])
    expect(useChoices({ ...controls, use_in: [] })).toEqual(['all', 'email', 'chat'])
  })
})

describe('markets', () => {
  it('keeps codes as the server does: two letters, upper-case, each once, in the order given', () => {
    expect(cleanMarkets(['lv', 'LV', ' gb ', 'GBR', 7, null, 'ee'])).toEqual(['LV', 'GB', 'EE'])
    expect(cleanMarkets([])).toEqual([])
  })

  it('names a country in the person\'s language, and falls back to the code', () => {
    expect(marketName('LV', 'en')).toBe('Latvia')
    expect(marketName('LV', 'de')).toBe('Lettland')
    expect(marketName('GB', 'es')).toBe('Reino Unido')
    expect(marketName('LV', 'not a language')).toBe('LV')
    expect(marketName('??', 'en')).toBe('??')
  })

  it('offers the server\'s countries by name, without the chosen ones', () => {
    expect(marketOptions(controls.markets, ['LV'], 'en')).toEqual([
      { code: 'EE', name: 'Estonia' }, { code: 'DE', name: 'Germany' }, { code: 'GB', name: 'United Kingdom' }, { code: 'US', name: 'United States' },
    ])
    // The order is the language's own: in German the United States (Vereinigte Staaten) stand before the United Kingdom.
    expect(marketOptions(controls.markets, [], 'de').map(option => option.code)).toEqual(['DE', 'EE', 'LV', 'US', 'GB'])
    expect(marketOptions([], ['LV'], 'en')).toEqual([])
  })

  it('adds only a country the server offers, once, and never more than it takes', () => {
    expect(addMarket([], 'lv', controls.markets, 3)).toEqual(['LV'])
    expect(addMarket(['LV'], 'LV', controls.markets, 3)).toEqual(['LV'])
    expect(addMarket(['LV'], 'FR', controls.markets, 3)).toEqual(['LV'])
    expect(addMarket(['LV'], '', controls.markets, 3)).toEqual(['LV'])
    expect(addMarket(['LV', 'EE', 'GB'], 'DE', controls.markets, 3)).toEqual(['LV', 'EE', 'GB'])
    expect(MARKETS_MAX).toBe(40)
  })

  it('says an answer\'s markets in a pill: the first names, then how many more', () => {
    expect(marketsLabel(['LV'], 'en')).toBe('Latvia')
    expect(marketsLabel(['LV', 'EE'], 'en')).toBe('Latvia, Estonia')
    expect(marketsLabel(['LV', 'EE', 'GB', 'DE'], 'en')).toBe('Latvia, Estonia +2')
    expect(marketsLabel([], 'en')).toBe('')
  })
})

describe('an answer\'s row and the Expired chip', () => {
  const items = [
    answer(1),
    answer(2, { markets: ['GB'], use_in: 'email', always_in_emails: true, validity: 'current' }),
    answer(3, { use_in: 'chat', always_in_emails: true, validity: 'expired', valid_until: '2026-10-31' }),
    answer(4, { validity: 'upcoming', valid_from: '2027-01-05', is_active: false }),
    answer(5, { markets: [], use_in: 'all', always_in_emails: false, validity: 'expired', valid_until: '2026-11-30' }),
  ]

  it('marks what an answer\'s controls hold, in a fixed order, and nothing for an answer with none', () => {
    expect(items.map(answerMarks)).toEqual([
      [],
      ['markets', 'email_only', 'pinned'],
      // An answer for the chat alone is no email's: its pin says nothing.
      ['chat_only', 'expired'],
      ['upcoming'],
      ['expired'],
    ])
  })

  it('counts an answer as in use only when it is switched on and inside its dates', () => {
    expect(items.map(inItsDates)).toEqual([true, true, false, false, false])
    expect(itemCounts(items)).toEqual({ total: 5, active: 2 })
    expect(expiredCount(items)).toBe(2)
    expect(expiredCount([answer(1)])).toBe(0)
  })

  it('leaves only the expired answers when the chip is pressed, together with the search and the category', () => {
    expect(filterItems(items, '', null, true).map(item => item.id)).toEqual([3, 5])
    expect(filterItems(items, 'question 5', null, true).map(item => item.id)).toEqual([5])
    expect(filterItems(items, '', 9, true)).toEqual([])
    expect(filterItems(items, '', null, false)).toHaveLength(5)
    expect(filterItems(items, '', null)).toHaveLength(5)
    expect(activeFilters('', null, [], true)).toEqual([{ key: 'expired', value: '' }])
    expect(activeFilters(' vat ', null, [], true)).toEqual([{ key: 'search', value: 'vat' }, { key: 'expired', value: '' }])
    expect(activeFilters('', null, [])).toEqual([])
  })

  it('writes a day with its year, as a date and never as an instant', () => {
    expect(dayOf('2026-12-31', 'en-GB')).toBe('31 Dec 2026')
    expect(dayOf('2026-12-31', 'en')).toBe('Dec 31, 2026')
    // The first of January stays the first wherever the browser is: the day is read in UTC, as it is written.
    expect(dayOf('2027-01-01', 'en-GB')).toBe('1 Jan 2027')
    expect(dayOf('2026-12-31', 'de')).toContain('2026')
    expect(dayOf(null, 'en')).toBe('')
    expect(dayOf('soon', 'en')).toBe('')
  })
})

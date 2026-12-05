import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  EFFORTS, FORMALITIES, GREETINGS, LENGTHS, PRICE_POLICIES, SPEEDS, addPhrase, changedFromDefault, changes, costFactor, isDirty, languageName, modelLabel,
  modelOptions, offered, phraseRefusal, problems, range, removePhrase, settingsErrorKey, tidyPhrase, writtenBy,
  type EmailSettings, type EmailSettingsLimits,
} from './emailSettingsLogic'

const defaults: EmailSettings = {
  model: 'gpt-6.2-sol', effort: 'high', speed: 'fast', length: 'as_instructed', formality: 'as_customer', greeting: 'as_customer', language: 'customer',
  price_policy: 'state_supported', follow_up_after_days: 3, open_points_named: 3, closing_line: '', always_mention: '', never_say: [],
}
const limits: EmailSettingsLimits = { follow_up_after_days: [2, 14], open_points_named: [1, 3], closing_line: 160, always_mention: 300, never_say: 10, phrase: 60 }
const models = [{ id: 'gpt-6.2-sol', input: 2, output: 10 }, { id: 'gpt-5.6-terra', input: 2, output: 12 }, { id: 'gpt-5.6-luna', input: 0.2, output: 1.2 },
  { id: 'gpt-6.2-astra', input: 8, output: 40 }]
const refused = (code: string, status = 422) => ({ response: { status, data: { error: code } } })

describe('a brand\'s email-assistant settings', () => {
  it('sends only the settings that changed, as the server keeps them', () => {
    expect(changes(defaults, defaults)).toEqual({})
    expect(isDirty(defaults, defaults)).toBe(false)
    const form = { ...defaults, effort: 'xhigh' as const, closing_line: '  Looking forward \n to your reply. ', never_say: ['unfortunately'] }
    expect(changes(form, defaults)).toEqual({ effort: 'xhigh', closing_line: 'Looking forward to your reply.', never_say: ['unfortunately'] })
    expect(isDirty(form, defaults)).toBe(true)
    // Spaces alone are no change, and the same phrases in the same order are the same list.
    expect(changes({ ...defaults, always_mention: '   ' }, defaults)).toEqual({})
    expect(changes({ ...form, never_say: ['unfortunately'] }, { ...form, closing_line: 'Looking forward to your reply.' })).toEqual({})
    // A setting put back to its default is sent, so the server stops keeping it.
    expect(changes(defaults, { ...defaults, length: 'brief', never_say: ['cheap'] })).toEqual({ length: 'as_instructed', never_say: [] })
  })

  it('counts the settings that are not at their default', () => {
    expect(changedFromDefault(defaults, defaults)).toBe(0)
    expect(changedFromDefault({ ...defaults, model: 'gpt-6.2-astra', follow_up_after_days: 5, never_say: ['cheap'] }, defaults)).toBe(3)
  })

  it('offers what the server lists, in its order, and only what this screen has words for', () => {
    expect(offered(EFFORTS, ['low', 'medium', 'high', 'xhigh'])).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(offered(EFFORTS, ['high', 'max', 'low'])).toEqual(['high', 'low'])
    // An answer without the list (an older server) still shows the choices.
    expect(offered(SPEEDS, undefined)).toEqual(['fast', 'standard'])
    expect(range([2, 14])).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
    expect(range([1, 3])).toEqual([1, 2, 3])
    expect(range(undefined)).toEqual([])
    expect(range([5, 2])).toEqual([])
  })

  it('names a model and says what it costs beside the default', () => {
    expect(modelLabel('gpt-5.6-terra')).toBe('GPT-5.6 Terra')
    expect(modelLabel('gpt-6.2-sol')).toBe('GPT-6.2 Sol')
    expect(modelLabel('gpt-6.2-astra')).toBe('GPT-6.2 Astra')
    const [sol, terra, luna, astra] = models
    expect(costFactor(sol, sol)).toBeNull()
    expect(costFactor(astra, sol)).toBe('4')
    expect(costFactor(luna, sol)).toBe('0.1')
    expect(costFactor(terra, sol)).toBe('1.2')
    expect(costFactor({ id: 'x', input: 2, output: 10.5 }, sol)).toBeNull()
    expect(costFactor({ id: 'x', input: 0, output: 0 }, sol)).toBeNull()
    expect(costFactor(astra, undefined)).toBeNull()

    expect(modelOptions(models, 'gpt-6.2-sol', 'gpt-6.2-astra')).toEqual([
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', isDefault: true, factor: null },
      { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', isDefault: false, factor: '1.2' },
      { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', isDefault: false, factor: '0.1' },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', isDefault: false, factor: '4' },
    ])
    // What the form holds is always in the list, offered by the plan or not.
    expect(modelOptions(models.slice(0, 2), 'gpt-6.2-sol', 'gpt-6.2-astra').map(model => model.id)).toEqual(['gpt-6.2-sol', 'gpt-5.6-terra', 'gpt-6.2-astra'])
  })

  it('names a fixed language in the reader\'s own language', () => {
    expect(languageName('de', 'en')).toBe('German')
    expect(languageName('lv', 'en')).toBe('Latvian')
    expect(languageName('de', 'de')).toBe('Deutsch')
    expect(languageName('not a code', 'en')).toBe('NOT A CODE')
  })

  it('keeps a phrase as the server does, and says why one cannot be added', () => {
    expect(tidyPhrase('  “Do not   hesitate” ')).toBe('Do not hesitate')
    expect(tidyPhrase('«как сказал»')).toBe('как сказал')
    expect(phraseRefusal([], 'unfortunately', limits)).toBeNull()
    expect(phraseRefusal([], ' "a" ', limits)).toBe('short')
    expect(phraseRefusal([], 'x'.repeat(61), limits)).toBe('long')
    expect(phraseRefusal(['Unfortunately'], ' unfortunately ', limits)).toBe('known')
    expect(phraseRefusal(Array.from({ length: 10 }, (_, n) => `phrase ${n}`), 'cheap', limits)).toBe('full')
    expect(addPhrase(['cheap'], ' “ASAP” ', limits)).toEqual(['cheap', 'ASAP'])
    expect(addPhrase(['cheap'], 'Cheap', limits)).toEqual(['cheap'])
    expect(removePhrase(['cheap', 'ASAP'], 'cheap')).toEqual(['ASAP'])
  })

  it('finds what the server would refuse before it is sent', () => {
    expect(problems(defaults, limits)).toEqual([])
    expect(problems({ ...defaults, follow_up_after_days: 1, open_points_named: 4 }, limits)).toEqual(['follow_up_after_days', 'open_points_named'])
    expect(problems({ ...defaults, follow_up_after_days: 2.5 }, limits)).toEqual(['follow_up_after_days'])
    expect(problems({ ...defaults, closing_line: 'x'.repeat(161), always_mention: 'x'.repeat(301) }, limits)).toEqual(['closing_line', 'always_mention'])
    expect(problems({ ...defaults, never_say: ['a'] }, limits)).toEqual(['never_say'])
    expect(problems({ ...defaults, never_say: Array.from({ length: 11 }, (_, n) => `phrase ${n}`) }, limits)).toEqual(['never_say'])
  })

  it('gives each of the server\'s own refusals its sentence', () => {
    expect(settingsErrorKey(refused('model_not_allowed'))).toBe('crm.sales.email_settings.errors.not_in_plan')
    expect(settingsErrorKey(refused('email_setting_money'))).toBe('crm.sales.email_settings.errors.money')
    expect(settingsErrorKey(refused('email_setting_terms'))).toBe('crm.sales.email_settings.errors.terms')
    expect(settingsErrorKey(refused('manager_only', 403))).toBeNull()
    expect(settingsErrorKey({ response: { status: 422, data: { errors: { effort: ['The selected effort is invalid.'] } } } })).toBeNull()
  })

  it('says which model wrote a draft and how hard it thought', () => {
    expect(writtenBy({ model: 'gpt-6.2-sol', effort: 'high' })).toEqual({ model: 'GPT-6.2 Sol', effort: 'high' })
    expect(writtenBy({ model: 'gpt-5.6-luna', effort: 'xhigh' })).toEqual({ model: 'GPT-5.6 Luna', effort: 'xhigh' })
    // An effort this screen has no word for is left unsaid; a draft from before this was recorded says nothing.
    expect(writtenBy({ model: 'gpt-6.2-sol', effort: 'max' })).toEqual({ model: 'GPT-6.2 Sol', effort: null })
    expect(writtenBy({ model: 'gpt-6.2-sol' })).toEqual({ model: 'GPT-6.2 Sol', effort: null })
    expect(writtenBy({})).toBeNull()
    expect(writtenBy({ model: null, effort: 'high' })).toBeNull()
  })

  it('has a word for every choice the server offers, in all five languages', () => {
    for (const lang of ['en', 'de', 'fr', 'es', 'ru']) {
      const words = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../i18n/sales.${lang}.json`), 'utf8')).email_settings
      const lists: [string, readonly string[]][] = [['effort', EFFORTS], ['effort_hint', EFFORTS], ['effort_name', EFFORTS], ['speed', SPEEDS], ['speed_hint', SPEEDS],
        ['length', LENGTHS], ['formality', FORMALITIES], ['greeting', GREETINGS], ['price_policy', PRICE_POLICIES], ['errors', ['not_in_plan', 'money', 'terms', 'phrase_known', 'phrase_full']]]
      for (const [group, codes] of lists) {
        for (const code of codes) expect(words[group][code], `${lang}: ${group}.${code}`).toEqual(expect.any(String))
        expect(Object.keys(words[group]).sort(), `${lang}: ${group}`).toEqual([...codes].sort())
      }
      // Each hint is one short line: it sits under its list, in sight.
      for (const hint of [...Object.values<string>(words.effort_hint), ...Object.values<string>(words.speed_hint)]) expect(hint.length, `${lang}: ${hint}`).toBeLessThanOrEqual(110)
    }
  })
})

import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { addRefusal, inUse, learnChoice, learnFlag, LESSON_ERRORS, lessonErrorKey, type Lesson } from './lessonLogic'

const lesson = (id: number, is_active = true): Lesson => ({ id, text: `Rule ${id} about how to write`, source: 'comment', is_active, inquiry_id: null, created_at: null })
const refused = (code: string) => ({ response: { status: 422, data: { error: code } } })

describe('what the email writer is taught', () => {
  it('remembers a manager\'s comment unless that was switched off on the device', () => {
    expect(learnChoice(null)).toBe(true)
    expect(learnChoice('on')).toBe(true)
    expect(learnChoice('off')).toBe(false)
  })

  it('sends the choice only for a manager and only with a comment', () => {
    expect(learnFlag(true, 'Shorter, lead with the price.', true)).toEqual({ learn: true })
    expect(learnFlag(true, 'Shorter, lead with the price.', false)).toEqual({})
    expect(learnFlag(false, 'Shorter, lead with the price.', true)).toEqual({})
    expect(learnFlag(true, '   ', true)).toEqual({})
  })

  it('says why a rule cannot be added yet', () => {
    const list = { limit: 3, length: 60, lessons: [lesson(1), lesson(2, false)] }
    expect(addRefusal('Lead with the price.', list)).toBeNull()
    expect(addRefusal('  Shorter. ', list)).toBe('short')
    expect(addRefusal('x'.repeat(61), list)).toBe('long')
    expect(addRefusal('Lead with the price.', { ...list, lessons: [lesson(1), lesson(2), lesson(3)] })).toBe('full')
    expect(inUse(list)).toBe(1)
  })

  it('gives each of the server\'s refusals its own sentence, in all five languages', () => {
    expect(lessonErrorKey(refused('lesson_money'))).toBe('crm.sales.lessons.errors.money')
    expect(lessonErrorKey(refused('lesson_known'))).toBe('crm.sales.lessons.errors.known')
    expect(lessonErrorKey(refused('manager_only'))).toBeNull()
    expect(lessonErrorKey(refused('money'))).toBeNull()
    for (const lang of ['en', 'de', 'fr', 'es', 'ru']) {
      const bundle = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../i18n/sales.${lang}.json`), 'utf8'))
      for (const reason of LESSON_ERRORS) {
        expect(bundle.lessons.errors[reason], `${lang}: ${reason}`).toEqual(expect.any(String))
      }
    }
  })
})

import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TimeField } from './TimeField'
import { firstHour, fitPop, inHours, minutesOf, parseTime, partsOf, steppedTime, withHour, withMinute } from './timePick'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key), i18n: { language: 'en-GB' } }),
}))

describe('the time picker’s rules', () => {
  it('reads a time however it is typed, in 24 hours', () => {
    expect(parseTime('9')).toBe('09:00')
    expect(parseTime('930')).toBe('09:30')
    expect(parseTime('0930')).toBe('09:30')
    expect(parseTime('1430')).toBe('14:30')
    expect(parseTime('9:5')).toBe('09:05')
    expect(parseTime('14.30')).toBe('14:30')
    expect(parseTime('14 30')).toBe('14:30')
    expect(parseTime('14h30')).toBe('14:30')
    expect(parseTime('14h')).toBe('14:00')
    expect(parseTime(' 23:59 ')).toBe('23:59')
    expect(parseTime('0')).toBe('00:00')
  })

  it('takes a twelve-hour time with its half of the day', () => {
    expect(parseTime('2pm')).toBe('14:00')
    expect(parseTime('2 PM')).toBe('14:00')
    expect(parseTime('2:15p')).toBe('14:15')
    expect(parseTime('12am')).toBe('00:00')
    expect(parseTime('12pm')).toBe('12:00')
    expect(parseTime('10:20 am')).toBe('10:20')
    // Thirteen in the afternoon is not a time.
    expect(parseTime('13pm')).toBeNull()
  })

  it('answers an empty box as no time and anything else as not a time', () => {
    expect(parseTime('')).toBe('')
    expect(parseTime('   ')).toBe('')
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('9:60')).toBeNull()
    expect(parseTime('soon')).toBeNull()
    expect(parseTime('12345')).toBeNull()
    expect(partsOf('09:30')).toEqual({ hour: 9, minute: 30 })
    expect(partsOf('09:30:00')).toEqual({ hour: 9, minute: 30 })
    expect(partsOf('')).toBeNull()
    expect(partsOf('25:00')).toBeNull()
  })

  it('offers the minutes of the step: every five, or every quarter', () => {
    expect(minutesOf(300)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55])
    expect(minutesOf(900)).toEqual([0, 15, 30, 45])
    expect(minutesOf()).toHaveLength(12)
    // Never finer than five minutes nor coarser than half an hour.
    expect(minutesOf(60)).toHaveLength(12)
    expect(minutesOf(3600)).toEqual([0, 30])
  })

  it('keeps the minutes when an hour is pressed and the hour when minutes are', () => {
    expect(withHour('10:20', 14)).toBe('14:20')
    expect(withHour('', 14)).toBe('14:00')
    expect(withMinute('10:20', 45)).toBe('10:45')
    // Minutes first: the hour is the working day's first (nine where it is not known).
    expect(withMinute('', 30)).toBe('09:30')
    expect(withMinute('', 30, 7)).toBe('07:30')
  })

  it('steps a time with the arrow keys, onto the step and never past the day', () => {
    expect(steppedTime('10:20', 1)).toBe('10:25')
    expect(steppedTime('10:20', -1)).toBe('10:15')
    expect(steppedTime('10:22', 1)).toBe('10:25')
    expect(steppedTime('10:22', -1)).toBe('10:20')
    expect(steppedTime('10:20', 1, 900)).toBe('10:30')
    expect(steppedTime('00:00', -1)).toBe('00:00')
    expect(steppedTime('23:55', 1)).toBe('23:55')
    expect(steppedTime('', 1)).toBe('09:00')
    expect(steppedTime('', -1, 300, 8)).toBe('08:00')
  })

  it('knows the working day’s hours', () => {
    const hours = { start: '09:00', end: '18:00' }
    expect([8, 9, 17, 18].map(h => inHours(h, hours))).toEqual([false, true, true, false])
    // A day that ends on the half hour still holds that hour.
    expect(inHours(18, { start: '09:00', end: '18:30' })).toBe(true)
    expect(inHours(3)).toBe(true)
    expect(firstHour(hours)).toBe(9)
    expect(firstHour({ start: '07:30', end: '15:00' })).toBe(7)
    expect(firstHour(null)).toBe(9)
  })

  it('puts the list under the box, inside what clips it, and above when there is only room there', () => {
    const size = { width: 300, height: 320 }
    const page = { left: 0, top: 0, right: 1900, bottom: 980 }
    // Room below: under the box, starting at its left edge.
    expect(fitPop({ left: 400, right: 700, top: 200, bottom: 240 }, size, page)).toEqual({ left: 0, up: false })
    // Near the right edge: pushed back inside, with the gutter.
    expect(fitPop({ left: 1700, right: 1880, top: 200, bottom: 240 }, size, page)).toEqual({ left: -108, up: false })
    // In a side panel that begins at 1500: never over its left edge.
    expect(fitPop({ left: 1505, right: 1700, top: 200, bottom: 240 }, size, { ...page, left: 1500 })).toEqual({ left: 3, up: false })
    // No room below but room above: above the box.
    expect(fitPop({ left: 400, right: 700, top: 700, bottom: 740 }, size, page)).toEqual({ left: 0, up: true })
    // Room in neither: it stays below (what clips it scrolls).
    expect(fitPop({ left: 400, right: 700, top: 300, bottom: 340 }, size, { ...page, bottom: 600 })).toEqual({ left: 0, up: false })
  })
})

describe('the time field', () => {
  it('is a text box that takes a typed time, with the list closed until it is asked for', () => {
    const html = renderToStaticMarkup(<TimeField id="start" value="10:20" onChange={() => {}} aria-label="Start" />)
    expect(html).toMatch(/^<div data-time-field="" class="relative ">/)
    expect(html).toMatch(/<input aria-label="Start" id="start" type="text" inputMode="numeric" autoComplete="off" spellCheck="false" role="combobox" aria-haspopup="dialog" aria-expanded="false" placeholder="--:--" maxLength="8" class="[^"]*pr-9 font-a-mono tabular-nums" value="10:20"\/>/)
    // The browser's own picker is gone, and with it its twelve-hour list.
    expect(html).not.toContain('type="time"')
    expect(html).not.toContain('data-time-pop')
  })

  it('shows a stored time without its seconds, an empty one as nothing, and can be switched off', () => {
    expect(renderToStaticMarkup(<TimeField value="09:30:00" onChange={() => {}} />)).toContain('value="09:30"')
    expect(renderToStaticMarkup(<TimeField value="" onChange={() => {}} />)).toContain('value=""')
    expect(renderToStaticMarkup(<TimeField value="" disabled onChange={() => {}} />)).toMatch(/<input [^>]*disabled=""/)
  })
})

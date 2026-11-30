import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DateField, DatePage } from './DateField'
import { addMonths, allowed, carried, dayName, dayText, isWeekend, monthGrid, monthText, monthsOf, movedDay, openingDay } from './datePick'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key), i18n: { language: 'en-GB' } }),
}))

describe('the date picker’s rules', () => {
  it('draws a month as six weeks from the Monday on or before its first day', () => {
    const november = monthGrid('2026-11-01')
    expect(november).toHaveLength(42)
    expect(november[0]).toBe('2026-10-26')            // 1 November 2026 is a Sunday
    expect(november[6]).toBe('2026-11-01')
    expect(november[41]).toBe('2026-12-06')
    // A month that begins on a Monday starts with itself; any day of the month names it.
    expect(monthGrid('2027-02-17')[0]).toBe('2027-02-01')
    expect(monthGrid('2027-02-01')[41]).toBe('2027-03-14')
  })

  it('steps months without leaving the month it lands in', () => {
    expect(addMonths('2026-11-30', 1)).toBe('2026-12-30')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')   // a leap year
    expect(addMonths('2026-03-31', -12)).toBe('2025-03-31')
    expect(carried('2026-11-30', '2027-02-01')).toBe('2027-02-28')
    expect(carried('2026-11-12', '2026-03-01')).toBe('2026-03-12')
  })

  it('moves the day in focus as the keys say', () => {
    expect(movedDay('2026-11-30', 'ArrowLeft')).toBe('2026-11-29')
    expect(movedDay('2026-11-30', 'ArrowRight')).toBe('2026-12-01')
    expect(movedDay('2026-11-30', 'ArrowUp')).toBe('2026-11-23')
    expect(movedDay('2026-11-30', 'ArrowDown')).toBe('2026-12-07')
    // The week is Monday to Sunday, as the planner's.
    expect(movedDay('2026-11-26', 'Home')).toBe('2026-11-23')
    expect(movedDay('2026-11-26', 'End')).toBe('2026-11-29')
    expect(movedDay('2026-11-30', 'PageUp')).toBe('2026-10-30')
    expect(movedDay('2026-11-30', 'PageDown')).toBe('2026-12-30')
    expect(movedDay('2026-11-30', 'PageDown', true)).toBe('2027-11-30')
    expect(movedDay('2026-11-30', 'Enter')).toBeNull()
    expect(movedDay('2026-11-30', 'a')).toBeNull()
  })

  it('knows which days may be chosen and where the page opens', () => {
    expect(allowed('2026-11-30')).toBe(true)
    expect(allowed('2026-11-30', '2026-11-30', '2026-11-30')).toBe(true)
    expect(allowed('2026-11-29', '2026-11-30')).toBe(false)
    expect(allowed('2026-12-01', null, '2026-11-30')).toBe(false)
    // A limit that is not a day limits nothing (a repeat's "until" before its first day is chosen).
    expect(allowed('2026-11-29', '')).toBe(true)
    expect(openingDay('2026-12-24', '2026-11-30')).toBe('2026-12-24')
    expect(openingDay('', '2026-11-30')).toBe('2026-11-30')
    expect(openingDay('not a day', '2026-11-30')).toBe('2026-11-30')
    expect(openingDay('', '2026-11-30', '2026-12-05')).toBe('2026-12-05')
    expect(openingDay('2026-12-24', '2026-11-30', null, '2026-12-01')).toBe('2026-12-01')
    expect(isWeekend('2026-11-28')).toBe(true)
    expect(isWeekend('2026-11-29')).toBe(true)
    expect(isWeekend('2026-11-30')).toBe(false)
  })

  it('writes a day and a month in the person’s language, as dates and never as instants', () => {
    expect(dayText('2026-11-30', 'en-GB', '2026-11-30')).toMatch(/^Mon,? 30 Nov$/)
    // Another year is said.
    expect(dayText('2027-01-04', 'en-GB', '2026-11-30')).toMatch(/^Mon,? 4 Jan 2027$/)
    expect(dayText('', 'en-GB', '2026-11-30')).toBe('')
    expect(dayText(null, 'en-GB', '2026-11-30')).toBe('')
    expect(dayName('2026-11-30', 'en-GB')).toMatch(/^Monday,? 30 November 2026$/)
    expect(monthText('2026-11-01', 'en-GB')).toBe('November 2026')
    // Spanish and Russian write months small; a title starts with a capital.
    expect(monthText('2026-11-01', 'es')).toMatch(/^Noviembre/)
    expect(monthText('2026-11-01', 'ru')).toMatch(/^Ноябрь/)
    const year = monthsOf('2026', 'en-GB')
    expect(year).toHaveLength(12)
    expect(year[0]).toEqual({ month: '2026-01-01', name: 'Jan' })
    expect(year[10].month).toBe('2026-11-01')
    expect(monthsOf('2026', 'fr')[1].name).toMatch(/^Févr/)
  })
})

describe('the date field', () => {
  const noop = () => {}

  it('is a button that says the day in words, with the month’s page closed until it is asked for', () => {
    const html = renderToStaticMarkup(<DateField id="day" value="2026-12-03" today="2026-11-30" onChange={noop} />)
    expect(html).toMatch(/^<div data-date-field="" data-date="2026-12-03" class="relative {2}">/)
    expect(html).toMatch(/<button id="day" type="button" aria-haspopup="dialog" aria-expanded="false" aria-describedby="[^"]+" class="[^"]*flex items-center gap-2 text-left">/)
    expect(html).toMatch(/<span id="[^"]+" class="min-w-0 flex-1 truncate ">Thu,? 3 Dec<\/span>/)
    // The browser's own picker is gone, and with it its calendar.
    expect(html).not.toContain('type="date"')
    expect(html).not.toContain('data-date-pop')
  })

  it('names itself with its day when it has no label of its own, offers a day when empty, and can be switched off', () => {
    const named = renderToStaticMarkup(<DateField pill value="2026-11-30" today="2026-11-30" aria-label="Pick a day" onChange={noop} />)
    expect(named).toMatch(/aria-label="Pick a day: Mon,? 30 Nov"/)
    expect(named).toContain('rounded-full')
    expect(named).toContain('inline-block')
    const empty = renderToStaticMarkup(<DateField value="" today="2026-11-30" aria-label="By a day" onChange={noop} />)
    expect(empty).toContain('aria-label="By a day"')
    expect(empty).toMatch(/<span id="[^"]+" class="min-w-0 flex-1 truncate text-a-text-2">Pick a day<\/span>/)
    expect(renderToStaticMarkup(<DateField value="" today="2026-11-30" disabled onChange={noop} />)).toMatch(/<button [^>]*disabled=""/)
  })
})

describe('a month’s page', () => {
  const noop = () => {}
  const page = (over: Partial<Parameters<typeof DatePage>[0]> = {}) => renderToStaticMarkup(
    <DatePage view="2026-11-01" mode="days" cursor="2026-11-30" value="2026-11-30" today="2026-11-26" clearable onPick={noop} onView={noop} onMode={noop} {...over} />,
  )

  it('shows the month from Monday, the chosen day filled, today ringed, and the months beside it quieter', () => {
    const html = page()
    expect(html).toMatch(/<button type="button" data-date-title="" aria-expanded="false"[^>]*>.*?November 2026/)
    expect(html).toContain('aria-label="Previous month"')
    expect(html).toContain('aria-label="Next month"')
    // Monday first.
    expect(html).toMatch(/>Mon<\/span>.*>Tue<\/span>.*>Sat<\/span>.*>Sun<\/span>/)
    expect(html.match(/data-day="/g)).toHaveLength(42)
    expect(html.indexOf('data-day="2026-10-26"')).toBeLessThan(html.indexOf('data-day="2026-11-01"'))
    // The chosen day: filled, pressed, and the one day Tab lands on.
    expect(html).toMatch(/data-day="2026-11-30" tabindex="0" aria-label="Monday,? 30 November 2026" aria-pressed="true" class="[^"]*bg-a-accent font-semibold text-a-accent-ink/)
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    // Today: ringed and said to be the day.
    expect(html).toMatch(/data-day="2026-11-26" tabindex="-1" aria-label="Thursday,? 26 November 2026" aria-pressed="false" aria-current="date" class="[^"]*ring-a-accent\/70/)
    // A day of October or December is marked as outside the month.
    expect(html).toMatch(/data-day="2026-10-31"[^>]*data-out=""/)
    expect(html).toMatch(/data-day="2026-12-01"[^>]*data-out=""/)
    expect(html).not.toMatch(/data-day="2026-11-15"[^>]*data-out/)
    expect(html).toContain('data-date-today=""')
    expect(html).toMatch(/data-date-clear=""[^>]*>.*No day/)
  })

  it('switches off the days that may not be chosen, and “no day” where one is needed', () => {
    const html = page({ min: '2026-11-20', value: '2026-11-22', cursor: '2026-11-22', clearable: false })
    expect(html).toMatch(/data-day="2026-11-19" tabindex="-1" disabled=""/)
    expect(html).toMatch(/data-day="2026-11-20" tabindex="-1" aria-label/)
    expect(html).not.toContain('data-date-clear')
    // Today itself may be out of reach.
    expect(page({ min: '2026-11-27' })).toMatch(/data-date-today="" disabled=""/)
    // Nothing chosen: nothing to clear.
    expect(page({ value: '' })).not.toContain('data-date-clear')
  })

  it('keeps a day for Tab to land on when the day in focus is on another page', () => {
    const html = page({ view: '2027-03-01', cursor: '2026-11-30', value: '' })
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html).toMatch(/data-day="2027-03-01" tabindex="0"/)
  })

  it('offers the year’s twelve months, the one shown filled and this month ringed', () => {
    const html = page({ mode: 'months', view: '2026-12-01' })
    expect(html).toMatch(/data-date-title="" aria-expanded="true"[^>]*>.*?>2026</)
    expect(html).toContain('aria-label="Previous year"')
    expect(html).toContain('aria-label="Next year"')
    expect(html.match(/data-month="/g)).toHaveLength(12)
    expect(html).toMatch(/data-month="2026-12" aria-pressed="true" class="[^"]*bg-a-accent font-semibold/)
    expect(html).toMatch(/data-month="2026-11" aria-pressed="false" class="[^"]*ring-a-accent\/70/)
    expect(html).not.toContain('data-day=')
  })
})

import { addDays, isDay, isoWeekday, monthStart, weekStart } from '../lib/dates'

/**
 * The date picker's rules (owner 2026-11-30: "improve calendar selection design"), pure: which days a month's page
 * shows, where the keys take the day in focus, which days may be chosen, and how a day and a month are written. A day
 * is the venue's wall clock as `YYYY-MM-DD`, or '' for none; a month is its first day. Weeks start on Monday, as the
 * planner's own week does. Every step is arithmetic on those digits (lib/dates), never the browser's zone.
 */

/** The days of a month's page: six weeks from the Monday on or before the first, so the page never changes height. */
export function monthGrid(month: string): string[] {
  const first = weekStart(monthStart(month))
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

/** The same day so many months on (or back); the 31st lands on a shorter month's last day. */
export function addMonths(ymd: string, months: number): string {
  const year = Number(ymd.slice(0, 4)), month = Number(ymd.slice(5, 7)), day = Number(ymd.slice(8, 10))
  const index = year * 12 + (month - 1) + months
  const y = Math.floor(index / 12), m = (index % 12 + 12) % 12
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** Whether a day may be chosen: not before `min`, not after `max` (either may be missing or not a day). */
export function allowed(day: string, min?: string | null, max?: string | null): boolean {
  if (isDay(min) && day < min) return false
  if (isDay(max) && day > max) return false
  return true
}

/**
 * Where a key takes the day in focus: the arrows a day or a week, Home and End the week's Monday and Sunday, Page Up
 * and Page Down a month (with Shift, a year). Null for any other key.
 */
export function movedDay(day: string, key: string, shift = false): string | null {
  switch (key) {
    case 'ArrowLeft': return addDays(day, -1)
    case 'ArrowRight': return addDays(day, 1)
    case 'ArrowUp': return addDays(day, -7)
    case 'ArrowDown': return addDays(day, 7)
    case 'Home': return weekStart(day)
    case 'End': return addDays(weekStart(day), 6)
    case 'PageUp': return addMonths(day, shift ? -12 : -1)
    case 'PageDown': return addMonths(day, shift ? 12 : 1)
    default: return null
  }
}

/** The day the page opens on: the one chosen, else today, brought inside what may be chosen. */
export function openingDay(value: string | null | undefined, today: string, min?: string | null, max?: string | null): string {
  const day = isDay(value) ? value : today
  if (isDay(min) && day < min) return min
  if (isDay(max) && day > max) return max
  return day
}

/** Whether a day is a Saturday or a Sunday (drawn quieter). */
export function isWeekend(day: string): boolean {
  return isoWeekday(day) >= 6
}

function utc(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? '')
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null
}

/** A chosen day as the box writes it: "Mon, 30 Nov", with the year only when it is not this one. */
export function dayText(ymd: string | null | undefined, lang: string, today: string): string {
  const day = utc(ymd ?? '')
  if (!day) return ''
  const sameYear = (ymd ?? '').slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(day)
}

/** A day's whole name, for a screen reader: "Monday, 30 November 2026". */
export function dayName(ymd: string, lang: string): string {
  const day = utc(ymd)
  return day ? new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day) : ''
}

/** A title starts with a capital in every language (Spanish, French and Russian write months small). */
const capital = (text: string, lang: string) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1)

/** A month's title: "November 2026". */
export function monthText(month: string, lang: string): string {
  const day = utc(month)
  return day ? capital(new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day), lang) : ''
}

/** The day in focus, carried to another month: the same day of it, or its last. */
export function carried(day: string, month: string): string {
  const months = (Number(month.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(month.slice(5, 7)) - Number(day.slice(5, 7))
  return addMonths(day, months)
}

/** The twelve months of a year, as their first days with their short names. */
export function monthsOf(year: string, lang: string): { month: string; name: string }[] {
  const names = new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' })
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}-01`
    return { month, name: capital(names.format(new Date(Date.UTC(Number(year), i, 1))), lang) }
  })
}

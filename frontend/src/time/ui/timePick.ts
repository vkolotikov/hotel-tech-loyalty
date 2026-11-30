/**
 * The time picker's rules (owner 2026-11-30: "modernize time pickup"), pure: what a typed time means, which hours and
 * minutes the pop-up offers, what a press on one makes of the time, what the arrow keys do, and where the pop-up goes
 * so it stays inside what clips it. Times are the venue's wall clock as `HH:MM`, in 24 hours, or '' for none.
 */

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (hour: number, minute: number) => `${pad(hour)}:${pad(minute)}`

/** `HH:MM` as its hour and minute, or null for anything else. */
export function partsOf(value: string | null | undefined): { hour: number; minute: number } | null {
  const m = /^(\d{2}):(\d{2})/.exec(value ?? '')
  if (!m) return null
  const hour = Number(m[1]), minute = Number(m[2])
  return hour <= 23 && minute <= 59 ? { hour, minute } : null
}

/**
 * What a person typed, as `HH:MM`: "9" is 09:00, "930" 09:30, "9:5" 09:05, "14.30" and "14 30" 14:30, "2pm" 14:00,
 * "12am" 00:00. An empty box is '' (no time); anything that is not a time of day is null (the box goes back).
 */
export function parseTime(raw: string): string | null {
  const text = raw.trim().toLowerCase()
  if (text === '') return ''
  const m = /^(\d{1,2})(?:\s*[:.,h\s]\s*(\d{1,2})?)?\s*(am|pm|a|p)?\.?$/.exec(text) ?? /^(\d{1,2})(\d{2})\s*(am|pm|a|p)?\.?$/.exec(text)
  if (!m) return null
  let hour = Number(m[1])
  const minute = m[2] === undefined ? 0 : Number(m[2])
  const half = m[3]?.[0]
  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = half === 'p' ? (hour % 12) + 12 : hour % 12
  }
  return hour <= 23 && minute <= 59 ? clock(hour, minute) : null
}

/** The minutes the pop-up offers for an input's `step` in seconds (300 is every five minutes, 900 every quarter). */
export function minutesOf(step = 300): number[] {
  const every = Math.min(30, Math.max(5, Math.round(step / 60)))
  return Array.from({ length: Math.floor(60 / every) }, (_, i) => i * every)
}

/** An hour pressed: the minutes stay (a time not chosen yet starts on the hour). */
export function withHour(value: string, hour: number): string {
  return clock(hour, partsOf(value)?.minute ?? 0)
}

/** Minutes pressed: the hour stays; without one yet it is the hour the day starts (the venue's, else nine). */
export function withMinute(value: string, minute: number, fallbackHour = 9): string {
  return clock(partsOf(value)?.hour ?? fallbackHour, minute)
}

/** The arrow keys in the box: a step later or earlier, never past the day's two ends; from nothing, the day's start. */
export function steppedTime(value: string, direction: -1 | 1, step = 300, fallbackHour = 9): string {
  const now = partsOf(value)
  if (!now) return clock(fallbackHour, 0)
  const every = Math.max(1, Math.round(step / 60))
  const minutes = Math.max(0, Math.min(23 * 60 + 59, now.hour * 60 + now.minute + direction * every))
  // A time between two steps lands on the step, not past it.
  const snapped = direction > 0 ? Math.floor(minutes / every) * every : Math.ceil(minutes / every) * every
  const landed = Math.max(0, Math.min(23 * 60 + 59, snapped))
  return clock(Math.floor(landed / 60), landed % 60)
}

/** Whether an hour is inside the working day (`09:00`–`18:00` holds nine up to and including seventeen). */
export function inHours(hour: number, hours?: { start: string; end: string } | null): boolean {
  const from = partsOf(hours?.start), to = partsOf(hours?.end)
  if (!from || !to) return true
  const last = to.minute > 0 ? to.hour : to.hour - 1
  return hour >= from.hour && hour <= last
}

/** The hour a time without one starts from: the working day's first, else nine. */
export function firstHour(hours?: { start: string; end: string } | null): number {
  return partsOf(hours?.start)?.hour ?? 9
}

export interface Box { left: number; right: number; top: number; bottom: number }

/**
 * Where the pop-up goes: under the box and starting at its left edge, pushed back inside whatever clips it (the
 * side panel, the dialog, the window), and above the box when there is no room below but there is above. `left` is in
 * pixels from the box's own left edge.
 */
export function fitPop(anchor: Box, size: { width: number; height: number }, clip: Box, gutter = 8): { left: number; up: boolean } {
  const wanted = Math.max(clip.left + gutter, Math.min(anchor.left, clip.right - size.width - gutter))
  const below = clip.bottom - anchor.bottom - gutter
  const above = anchor.top - clip.top - gutter
  return { left: Math.round(wanted - anchor.left), up: size.height > below && above >= size.height }
}

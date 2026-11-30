import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { monthStart } from '../lib/dates'
import { weekdayName } from '../lib/format'
import { clipOf } from './clip'
import { addMonths, allowed, carried, dayName, dayText, isWeekend, monthGrid, monthText, monthsOf, movedDay, openingDay } from './datePick'
import { CONTROL } from './inputs'
import { fitPop } from './timePick'

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]
const ARROW = 'grid h-8 w-8 place-items-center rounded-lg text-a-text-2 transition-colors hover:bg-a-surface-2 hover:text-a-text focus-visible:outline-2 focus-visible:outline-a-accent'

type Mode = 'days' | 'months'

/**
 * A month's page of the date picker, as the pop-up draws it: the month's title (a press on it offers the year's twelve
 * months), the arrows, the weeks from Monday, and under them Today and — where a day may be left out — "No day". The
 * day chosen is filled, today is ringed, the days of the months beside it and the weekends are quieter, and a day that
 * may not be chosen is switched off. It keeps no state: the field hands it everything and hears what was pressed.
 */
export function DatePage({ view, mode, cursor, value, today, min, max, clearable, onPick, onView, onMode }: {
  /** The month shown, as its first day. */
  view: string
  mode: Mode
  /** The day the keys are on. */
  cursor: string
  value: string
  today: string
  min?: string | null
  max?: string | null
  clearable: boolean
  onPick: (day: string) => void
  /** Another month, by so many months. */
  onView: (months: number) => void
  onMode: (mode: Mode, month?: string) => void
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const days = monthGrid(view)
  const year = view.slice(0, 4)
  const inMonth = (day: string) => day.slice(0, 7) === view.slice(0, 7)
  // The one day of the page that Tab lands on: the day in focus, else the first that may be chosen.
  const stop = days.includes(cursor) ? cursor : days.find(day => inMonth(day) && allowed(day, min, max)) ?? days[0]
  const months = mode === 'months'

  const look = (day: string) => {
    if (day === value) return 'bg-a-accent font-semibold text-a-accent-ink shadow-a-sm'
    if (day === today) return 'font-semibold text-a-accent-text ring-1 ring-inset ring-a-accent/70 hover:bg-a-accent/15'
    if (!inMonth(day)) return 'text-a-text-2 opacity-55 hover:bg-a-surface-2 hover:opacity-100'
    return isWeekend(day) ? 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text' : 'text-a-text hover:bg-a-surface-2'
  }

  return (
    <>
      <div className="mb-2 flex items-center gap-1">
        <button type="button" data-date-title="" aria-expanded={months} onClick={() => onMode(months ? 'days' : 'months')}
          title={t('time.datepick.month', 'Choose the month')}
          className="inline-flex h-8 min-w-0 items-center gap-1 rounded-lg px-2 font-a-display text-base text-a-text transition-colors hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent">
          <span className="truncate" aria-live="polite">{months ? year : monthText(view, lang)}</span>
          <ChevronDown size={14} aria-hidden className={`shrink-0 text-a-text-2 transition-transform ${months ? 'rotate-180' : ''}`} />
        </button>
        <span className="ml-auto flex shrink-0 items-center">
          <button type="button" data-date-prev="" onClick={() => onView(months ? -12 : -1)} className={ARROW}
            aria-label={months ? t('time.datepick.prev_year', 'Previous year') : t('time.datepick.prev', 'Previous month')}
            title={months ? t('time.datepick.prev_year', 'Previous year') : t('time.datepick.prev', 'Previous month')}><ChevronLeft size={17} aria-hidden /></button>
          <button type="button" data-date-next="" onClick={() => onView(months ? 12 : 1)} className={ARROW}
            aria-label={months ? t('time.datepick.next_year', 'Next year') : t('time.datepick.next', 'Next month')}
            title={months ? t('time.datepick.next_year', 'Next year') : t('time.datepick.next', 'Next month')}><ChevronRight size={17} aria-hidden /></button>
        </span>
      </div>

      {months ? (
        <div role="group" aria-label={year} data-date-months="" className="grid grid-cols-3 gap-1.5 py-1">
          {monthsOf(year, lang).map(({ month, name }) => {
            const shown = month === view
            const now = month === monthStart(today)
            return (
              <button key={month} type="button" data-month={month.slice(0, 7)} aria-pressed={shown} onClick={() => onMode('days', month)}
                className={`grid h-11 place-items-center rounded-lg text-sm transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${shown ? 'bg-a-accent font-semibold text-a-accent-ink' : now ? 'font-semibold text-a-accent-text ring-1 ring-inset ring-a-accent/70 hover:bg-a-accent/15' : 'bg-a-surface-2 text-a-text hover:bg-a-accent/20'}`}>
                {name}
              </button>
            )
          })}
        </div>
      ) : (
        <>
          <div aria-hidden className="grid grid-cols-7 pb-1">
            {WEEKDAYS.map(day => (
              <span key={day} className={`grid h-6 place-items-center text-xs font-semibold text-a-text-2 ${day >= 6 ? 'opacity-70' : ''}`}>{weekdayName(day, lang)}</span>
            ))}
          </div>
          <div role="group" aria-label={monthText(view, lang)} data-date-days="" className="grid grid-cols-7 gap-y-0.5">
            {days.map((day, i) => (
              // Keyed by its place on the page: the buttons stay while the month changes, so the focus is never lost.
              <button key={i} type="button" data-day={day} tabIndex={day === stop ? 0 : -1} disabled={!allowed(day, min, max)}
                aria-label={dayName(day, lang)} aria-pressed={day === value} aria-current={day === today ? 'date' : undefined}
                data-out={inMonth(day) ? undefined : ''} onClick={() => onPick(day)}
                className={`grid h-9 place-items-center rounded-lg text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-a-accent disabled:pointer-events-none disabled:opacity-30 ${look(day)}`}>
                {Number(day.slice(8, 10))}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-a-border pt-2">
        <button type="button" data-date-today="" disabled={!allowed(today, min, max)} onClick={() => onPick(today)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-a-accent-text transition-colors hover:bg-a-accent/10 focus-visible:outline-2 focus-visible:outline-a-accent disabled:opacity-40">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-a-accent" />{t('time.common.today', 'Today')}
        </button>
        {clearable && value !== '' && (
          <button type="button" data-date-clear="" onClick={() => onPick('')}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-a-text-2 transition-colors hover:bg-a-surface-2 hover:text-a-text focus-visible:outline-2 focus-visible:outline-a-accent">
            <X size={14} aria-hidden />{t('time.datepick.clear', 'No day')}
          </button>
        )}
      </div>
    </>
  )
}

/**
 * A day (owner 2026-11-30: "improve calendar selection design"), in place of the browser's own picker, which drew its
 * calendar in the browser's colours, wrote the day in the browser's habit and started the week on the browser's day.
 * The box says the day in words ("Mon, 30 Nov"); a press opens a month's page in the planner's own look — weeks from
 * Monday, as the planner's week, today ringed, the chosen day filled — with the months of the year one press away.
 * From the keyboard: the arrows move a day or a week, Home and End to the week's ends, Page Up and Page Down a month
 * (with Shift a year), Enter chooses, Escape closes. The value is the venue's wall clock as `YYYY-MM-DD`, or '' for
 * none; `today` is the venue's today, never the browser's.
 */
export function DateField({
  value, onChange, today, min, max, clearable = true, disabled = false, pill = false, placeholder, id, className = '', 'aria-label': label,
}: {
  value: string
  onChange: (next: string) => void
  /** The venue's today (`boot.venue.today`). */
  today: string
  min?: string | null
  max?: string | null
  /** Whether "no day" may be chosen (a task for the pool). */
  clearable?: boolean
  disabled?: boolean
  /** Drawn as a pill for a toolbar, as wide as its words. */
  pill?: boolean
  placeholder?: string
  id?: string
  className?: string
  'aria-label'?: string
}) {
  const { t, i18n } = useTranslation()
  const own = useId()
  const popId = `${own}-pop`
  const textId = `${own}-text`
  const shown = (value ?? '').slice(0, 10)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('days')
  const [cursor, setCursor] = useState(() => openingDay(shown, today, min, max))
  const [view, setView] = useState(() => monthStart(cursor))
  const [place, setPlace] = useState<{ left: number; up: boolean }>({ left: 0, up: false })
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  // The day in focus takes the focus only when the keys (or opening) moved it, never under a hand on the arrows.
  const want = useRef(false)

  const show = () => {
    const day = openingDay(shown, today, min, max)
    setCursor(day)
    setView(monthStart(day))
    setMode('days')
    want.current = true
    setOpen(true)
  }
  const hide = (back: boolean) => {
    setOpen(false)
    if (back) trigger.current?.focus({ preventScroll: true })
  }

  // Under the box, kept inside whatever clips it; above when there is no room below.
  useLayoutEffect(() => {
    if (!open || !box.current || !pop.current) return
    const next = fitPop(box.current.getBoundingClientRect(), { width: pop.current.offsetWidth, height: pop.current.offsetHeight }, clipOf(box.current))
    setPlace(before => (before.left === next.left && before.up === next.up ? before : next))
  }, [open])

  useEffect(() => {
    if (!open || !want.current || mode !== 'days') return
    want.current = false
    pop.current?.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus({ preventScroll: true })
  })

  // A press anywhere else closes it.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const pick = (day: string) => {
    if (day !== shown) onChange(day)
    hide(true)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // Escape closes the page of days, not the form around it.
      e.preventDefault()
      e.stopPropagation()
      hide(true)
      return
    }
    if (mode !== 'days' || !(e.target as HTMLElement).closest('[data-day]')) return
    const next = movedDay(cursor, e.key, e.shiftKey)
    if (!next) return
    e.preventDefault()
    if (!allowed(next, min, max)) return
    want.current = true
    setCursor(next)
    setView(monthStart(next))
  }

  const text = shown ? dayText(shown, i18n.language, today) : ''
  const empty = placeholder ?? t('time.datepick.title', 'Pick a day')
  const face = pill
    ? 'inline-flex h-[34px] max-w-full items-center gap-2 rounded-full border border-a-border bg-a-surface px-3 text-sm text-a-text shadow-a-sm transition-colors hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent disabled:opacity-60'
    : `${CONTROL} flex items-center gap-2 text-left`

  return (
    <div ref={box} data-date-field="" data-date={shown} className={`relative ${pill ? 'inline-block max-w-full' : ''} ${className}`}
      onBlur={e => { const to = e.relatedTarget as Node | null; if (to && !e.currentTarget.contains(to)) setOpen(false) }}>
      <button ref={trigger} id={id} type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popId : undefined}
        aria-label={label ? (text ? `${label}: ${text}` : label) : undefined} aria-describedby={label ? undefined : textId}
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); show() } }}
        className={face}>
        <CalendarDays size={16} aria-hidden className="shrink-0 text-a-text-2" />
        <span id={textId} className={`min-w-0 flex-1 truncate ${text ? '' : 'text-a-text-2'}`}>{text || empty}</span>
      </button>

      {open && !disabled && (
        <div ref={pop} id={popId} role="dialog" aria-label={t('time.datepick.title', 'Pick a day')} data-date-pop="" onKeyDown={onKey}
          style={{ left: place.left }}
          className={`absolute z-50 w-[19rem] max-w-[calc(100vw-1rem)] rounded-2xl border border-a-border bg-a-surface p-3 shadow-a-lg animate-a-pop ${place.up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}>
          <DatePage view={view} mode={mode} cursor={cursor} value={shown} today={today} min={min} max={max} clearable={clearable}
            onPick={pick}
            onView={months => {
              // The day in focus goes with the page, where it may: the grid always keeps a day for Tab to land on.
              const next = addMonths(cursor, months)
              if (allowed(next, min, max)) setCursor(next)
              setView(monthStart(addMonths(view, months)))
            }}
            onMode={(next, month) => {
              if (month) {
                const day = carried(cursor, month)
                if (allowed(day, min, max)) setCursor(day)
                setView(month)
                want.current = true
              }
              setMode(next)
            }} />
        </div>
      )}
    </div>
  )
}

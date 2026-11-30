import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, X } from 'lucide-react'
import { CONTROL } from './inputs'
import { firstHour, fitPop, inHours, minutesOf, parseTime, partsOf, steppedTime, withHour, withMinute, type Box } from './timePick'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const pad = (n: number) => String(n).padStart(2, '0')

/** What clips the pop-up: the nearest ancestor that scrolls or hides its overflow, cut to the window. */
function clipOf(el: HTMLElement): Box {
  const page: Box = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight }
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) {
      const r = node.getBoundingClientRect()
      return { left: Math.max(page.left, r.left), top: Math.max(page.top, r.top), right: Math.min(page.right, r.right), bottom: Math.min(page.bottom, r.bottom) }
    }
  }
  return page
}

/**
 * A time of day (owner 2026-11-30: "modernize time pickup"), in place of the browser's own picker, which drew its
 * list in the browser's colours and its hours in the browser's twelve-hour habit. The box takes a typed time in any
 * of the usual ways ("930", "9:30", "14.30", "2pm") and the arrow keys step it; the pop-up under it offers the hours
 * as one grid — the working day's standing out — and the minutes as another, so a time is two presses. Always in 24
 * hours, as the calendar writes them. The value is the venue's wall clock as `HH:MM`, or '' for none.
 */
export function TimeField({
  value, onChange, step = 300, hours, disabled = false, clearable = true, id, className = '', ...rest
}: {
  value: string
  onChange: (next: string) => void
  /** As a native time input's: the seconds between the minutes offered (300, 900). */
  step?: number
  /** The working day, whose hours stand out in the grid. */
  hours?: { start: string; end: string } | null
  disabled?: boolean
  /** Whether "no time" may be chosen (a task without a time yet). */
  clearable?: boolean
  id?: string
  className?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
}) {
  const { t } = useTranslation()
  const own = useId()
  const popId = `${own}-pop`
  const shown = (value ?? '').slice(0, 5)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [place, setPlace] = useState<{ left: number; up: boolean }>({ left: 0, up: false })
  const box = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const parts = partsOf(shown)
  const minutes = minutesOf(step)
  const start = firstHour(hours)

  // Under the box, kept inside whatever clips it; above when there is no room below.
  useLayoutEffect(() => {
    if (!open || !box.current || !pop.current) return
    const next = fitPop(box.current.getBoundingClientRect(), { width: pop.current.offsetWidth, height: pop.current.offsetHeight }, clipOf(box.current))
    setPlace(before => (before.left === next.left && before.up === next.up ? before : next))
  }, [open])

  // A press anywhere else closes it.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const commit = () => {
    if (draft === null) return
    const parsed = parseTime(draft)
    setDraft(null)
    if (parsed === null || (parsed === '' && !clearable)) return
    if (parsed !== shown) onChange(parsed)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      setDraft(null)
      onChange(steppedTime(parseTime(draft ?? shown) || shown, e.key === 'ArrowUp' ? 1 : -1, step, start))
    } else if (e.key === 'Enter') {
      // Enter takes the time typed and closes the list; it does not send the form around it.
      if (draft !== null || open) e.preventDefault()
      commit()
      setOpen(false)
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setDraft(null)
      setOpen(false)
    }
  }

  const cell = (on: boolean, quiet: boolean) => `grid h-8 place-items-center rounded-lg font-a-mono text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-accent font-semibold text-a-accent-ink' : quiet ? 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text' : 'bg-a-surface-2 text-a-text hover:bg-a-accent/20'}`

  return (
    <div ref={box} data-time-field="" className={`relative ${className}`}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { commit(); setOpen(false) } }}>
      <input {...rest} id={id} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} disabled={disabled}
        role="combobox" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popId : undefined}
        value={draft ?? shown} placeholder="--:--" maxLength={8}
        onChange={e => { setDraft(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKey}
        className={`${CONTROL} pr-9 font-a-mono tabular-nums`} />
      <Clock size={16} aria-hidden className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 ${disabled ? 'text-a-text-2 opacity-60' : 'text-a-text-2'}`} />

      {open && !disabled && (
        <div ref={pop} id={popId} role="dialog" aria-label={t('time.timepick.title', 'Pick a time')} data-time-pop=""
          style={{ left: place.left }}
          className={`absolute z-50 w-[19rem] max-w-[calc(100vw-1rem)] rounded-2xl border border-a-border bg-a-surface p-3 shadow-a-lg animate-a-pop ${place.up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            {shown !== ''
              ? <p data-time-shown="" className="font-a-display text-2xl tabular-nums leading-none text-a-text" aria-live="polite">{shown}</p>
              : <p className="text-sm font-semibold text-a-text">{t('time.timepick.title', 'Pick a time')}</p>}
            {clearable && shown !== '' && (
              <button type="button" data-time-clear="" onClick={() => { setDraft(null); onChange(''); setOpen(false) }}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold text-a-text-2 hover:bg-a-surface-2 hover:text-a-text focus-visible:outline-2 focus-visible:outline-a-accent">
                <X size={13} aria-hidden />{t('time.timepick.clear', 'No time')}
              </button>
            )}
          </div>

          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.timepick.hour', 'Hour')}</p>
          <div role="group" aria-label={t('time.timepick.hour', 'Hour')} className="grid grid-cols-6 gap-1">
            {HOURS.map(hour => (
              <button key={hour} type="button" data-hour={hour} aria-pressed={parts?.hour === hour}
                onClick={() => { setDraft(null); onChange(withHour(shown, hour)) }}
                className={cell(parts?.hour === hour, !inHours(hour, hours))}>{pad(hour)}</button>
            ))}
          </div>

          <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.timepick.minute', 'Minutes')}</p>
          <div role="group" aria-label={t('time.timepick.minute', 'Minutes')} className="grid grid-cols-6 gap-1">
            {minutes.map(minute => (
              <button key={minute} type="button" data-minute={minute} aria-pressed={parts?.minute === minute}
                // The minutes finish a time: the list closes and the box has it.
                onClick={() => { setDraft(null); onChange(withMinute(shown, minute, start)); setOpen(false) }}
                className={cell(parts?.minute === minute, false)}>:{pad(minute)}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

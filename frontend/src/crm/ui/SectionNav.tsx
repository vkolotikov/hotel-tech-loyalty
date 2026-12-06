import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { TONE_CHIP, type Tone } from './tones'

export interface Section<T extends string> {
  key: T
  icon: LucideIcon
  title: string
  /** One line of what the section is for. */
  caption?: string
  /** A count or a state beside the title (what waits there). */
  badge?: ReactNode
  tone?: Tone
  /** A board's tile (owner 2026-12-06, "logical easy understandable configuration"): the section's state in a few words. */
  fact?: string
  /** A state said by a dot before the fact (on, off, needs you); its word is the fact itself. */
  state?: 'success' | 'pending' | 'neutral' | 'danger'
}

const STATE_DOT = { success: 'bg-a-st-confirmed', pending: 'bg-a-st-pending', neutral: 'bg-a-text-2/50', danger: 'bg-a-danger' } as const

/** Which section the arrow keys, Home and End move to (one tab stop for the whole row). */
// eslint-disable-next-line react-refresh/only-export-components
export function sectionAfter<T extends string>(keys: readonly T[], current: T, key: string): T | null {
  const i = keys.indexOf(current)
  if (i < 0 || keys.length === 0) return null
  if (key === 'ArrowRight' || key === 'ArrowDown') return keys[(i + 1) % keys.length]
  if (key === 'ArrowLeft' || key === 'ArrowUp') return keys[(i - 1 + keys.length) % keys.length]
  if (key === 'Home') return keys[0]
  if (key === 'End') return keys[keys.length - 1]
  return null
}

/**
 * A page's sections (round 2, "structured sections"; round 5, owner 2026-11-12, "minimize copy, more icons … tabs"): one
 * strip of tabs, each its icon in its tone, its title and what waits there; the line of what a section is for is the
 * tab's tooltip. A tab list with one tab stop controlling `panelId`; the page keeps the chosen section in its address
 * (`?tab=`). The strip scrolls sideways on a phone rather than wrapping. `compact` is kept for callers of round 2.
 */
export function SectionNav<T extends string>({ label, idPrefix, panelId, sections, value, onChange, board = false }: {
  label: string
  idPrefix: string
  panelId: string
  sections: Section<T>[]
  value: T
  onChange: (next: T) => void
  compact?: boolean
  /**
   * Set up's pages (owner 2026-12-06, "full width … more icons … easy understandable configuration"): on a wide screen
   * the sections are tiles across the page's width, each with its icon and its state (`fact`, `state`), so the page
   * says at a glance what is done and what waits; on a phone the same strip as ever.
   */
  board?: boolean
}) {
  const keys = sections.map(s => s.key)
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = sectionAfter(keys, value, e.key)
    if (!next) return
    e.preventDefault()
    onChange(next)
    document.getElementById(`${idPrefix}-${next}`)?.focus()
  }
  const strip = useRef<HTMLDivElement>(null)
  // Where the sections do not fit the strip scrolls sideways: keep the open one in view (one opened from the address
  // too), and ask again when a count arrives and pushes the later sections to the right.
  const widths = sections.map(s => `${s.key}:${typeof s.badge === 'number' || typeof s.badge === 'string' ? s.badge : ''}`).join('|')
  useEffect(() => {
    const el = strip.current
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!el || !tab || el.scrollWidth <= el.clientWidth) return
    const offset = tab.getBoundingClientRect().left - el.getBoundingClientRect().left
    if (offset < 0 || offset + tab.offsetWidth > el.clientWidth) el.scrollLeft += offset - 8
  }, [value, widths])
  if (board) return (
    <div ref={strip} role="tablist" aria-label={label}
      className="flex gap-1 overflow-x-auto rounded-2xl border border-a-border bg-a-surface p-1.5 shadow-a-sm [scrollbar-width:none] lg:grid lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] lg:gap-2 lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
      {sections.map(({ key, icon: Icon, title, caption, badge, tone = 'accent', fact, state }) => {
        const on = key === value
        return (
          <button key={key} type="button" role="tab" id={`${idPrefix}-${key}`} aria-selected={on} aria-controls={panelId} tabIndex={on ? 0 : -1}
            data-section={key} title={caption} onClick={() => onChange(key)} onKeyDown={onKey}
            className={`group relative flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-a-accent lg:min-h-[4.25rem] lg:gap-2.5 lg:rounded-2xl lg:border lg:px-2.5 lg:py-2.5 2xl:gap-3 2xl:px-3 lg:shadow-a-sm ${on ? 'bg-a-accent/15 text-a-text lg:border-a-accent/70 lg:bg-a-accent/10' : 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text lg:border-a-border lg:bg-a-surface lg:hover:border-a-text-2/40 lg:hover:bg-a-surface'}`}>
            <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg lg:h-9 lg:w-9 lg:rounded-xl 2xl:h-10 2xl:w-10 ${TONE_CHIP[tone]}`}><Icon size={15} className="lg:hidden" /><Icon size={19} className="hidden lg:block" /></span>
            <span className="min-w-0 lg:flex-1">
              <span className="block whitespace-nowrap leading-tight lg:whitespace-normal lg:text-a-text">{title}</span>
              {fact && (
                <span className="mt-0.5 hidden min-w-0 items-start gap-1.5 text-xs font-normal leading-snug text-a-text-2 lg:flex">
                  {state && <span aria-hidden className={`mt-[0.35rem] h-1.5 w-1.5 shrink-0 rounded-full ${STATE_DOT[state]}`} />}
                  <span className="line-clamp-2 [overflow-wrap:anywhere]">{fact}</span>
                </span>
              )}
            </span>
            {badge !== undefined && badge !== null && badge !== 0 && (
              <span className="shrink-0 rounded-full bg-a-accent px-1.5 text-center text-xs font-semibold leading-5 text-a-accent-ink">{badge}</span>
            )}
          </button>
        )
      })}
    </div>
  )
  return (
    <div className="rounded-2xl border border-a-border bg-a-surface p-1.5 shadow-a-sm">
      <div ref={strip} role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {sections.map(({ key, icon: Icon, title, caption, badge, tone = 'accent' }) => {
          const on = key === value
          return (
            <button key={key} type="button" role="tab" id={`${idPrefix}-${key}`} aria-selected={on} aria-controls={panelId} tabIndex={on ? 0 : -1}
              data-section={key} title={caption} onClick={() => onChange(key)} onKeyDown={onKey}
              className={`flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-accent/15 text-a-text' : 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text'}`}>
              <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={15} /></span>
              <span className="whitespace-nowrap">{title}</span>
              {badge !== undefined && badge !== null && badge !== 0 && (
                <span className="shrink-0 rounded-full bg-a-accent px-1.5 text-center text-xs font-semibold leading-5 text-a-accent-ink">{badge}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

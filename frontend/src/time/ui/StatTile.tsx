import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { Tipped } from './InfoTip'
import { TONE_CHIP, TONE_TEXT, type Tone } from './tones'

export type { Tone }

/**
 * A figure with its label and a short fact beside it; a link when `to` is set. Compact since 2026-11-29 ("minimize
 * copy"): the icon at the start, the label over the figure, so a row of figures takes half the height it did. `hint`
 * is for a fact that is data ("of 8 h", "2 late"); the sentence of what the figure counts is `tip`: a bubble over the
 * tile on hover, focus and tap (so a phone reaches it too), and a link's own tooltip.
 */
export function StatTile({ label, value, hint, tip, bar, dense = false, icon: Icon, tone = 'neutral', to }: {
  label: string
  value: ReactNode
  hint?: ReactNode
  tip?: string
  /** How far along the figure is, drawn as a short bar beside it (0–100; the colour is a load bar's state or the accent). */
  bar?: { pct: number; state?: 'ok' | 'high' | 'over' | 'accent' }
  /** A small tile for a tight column (My day, 2026-11-30): the icon beside the label, the figure, its bar under it. */
  dense?: boolean
  icon?: LucideIcon
  tone?: Tone
  to?: string
}) {
  const fill = bar ? <span className={`block h-full rounded-full ${bar.state === 'accent' || !bar.state ? 'bg-a-accent' : `time-load-${bar.state}`}`} style={{ width: `${Math.max(0, Math.min(100, bar.pct))}%` }} /> : null
  const body = dense ? (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-1.5 text-xs font-medium leading-4 text-a-text-2" title={label}>
        {Icon && <Icon size={13} aria-hidden className={`shrink-0 ${TONE_TEXT[tone]}`} />}<span className="truncate">{label}</span>
      </p>
      <p className="mt-0.5 flex min-w-0 items-baseline gap-x-1.5">
        <span className="shrink-0 font-a-display text-xl leading-7 text-a-text">{value}</span>
        {hint !== undefined && hint !== null && hint !== '' && <span className="min-w-0 truncate text-xs text-a-text-2">{hint}</span>}
      </p>
      {/* The bar's line is kept where a figure has none, so a row of tiles stands level. */}
      <span aria-hidden data-stat-bar={bar ? Math.round(bar.pct) : undefined} className={`mt-1.5 block h-1.5 overflow-hidden rounded-full ${bar ? 'bg-a-surface-2' : ''}`}>{fill}</span>
    </div>
  ) : (
    <div className="flex min-w-0 items-center gap-3">
      {Icon && <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONE_CHIP[tone]}`}><Icon size={17} /></span>}
      <div className="min-w-0 flex-1">
        {/* Two lines before an ellipsis: on a phone's half-width tile a label still says what it counts. */}
        <p className="line-clamp-2 break-words text-xs font-medium leading-snug text-a-text-2" title={label}>{label}</p>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="shrink-0 font-a-display text-2xl leading-tight text-a-text">{value}</span>
          {bar && (
            <span aria-hidden data-stat-bar={Math.round(bar.pct)} className="h-1.5 min-w-10 max-w-28 flex-1 self-center overflow-hidden rounded-full bg-a-surface-2">{fill}</span>
          )}
          {hint !== undefined && hint !== null && hint !== '' && <span className="min-w-0 text-xs leading-snug text-a-text-2">{hint}</span>}
        </p>
      </div>
    </div>
  )
  const box = `block min-w-0 rounded-2xl border border-a-border bg-a-surface shadow-a-sm ${dense ? 'px-3 py-2.5' : 'px-3.5 py-3'}`
  return to
    ? <Link to={to} title={tip} className={`${box} transition-colors hover:border-a-accent/40 focus-visible:outline-2 focus-visible:outline-a-accent`}>{body}</Link>
    : tip
      ? <Tipped as="div" text={tip} data-stat-tip="" className={box}>{body}</Tipped>
      : <div className={box}>{body}</div>
}

/**
 * A row of figures: two across on a phone, as many as fit on a wide screen (at most six). `strip` draws them on a wide
 * screen as one bar divided by hairlines (the owner's design, 2026-11-29) instead of a card each. `columns` sets
 * the columns itself, for figures in a column beside something wider (My day: two across, four where its column is
 * wide — classes that ask the page's own width, not the window's).
 */
export function StatRow({ label, count, strip = false, columns, children }: { label?: string; count: number; strip?: boolean; columns?: string; children: ReactNode }) {
  const cols = count >= 6 ? 'lg:grid-cols-6' : count === 5 ? 'lg:grid-cols-5' : count === 4 ? 'lg:grid-cols-4' : count === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
  return <div role="group" aria-label={label} data-stat-strip={strip ? '' : undefined} className={`grid gap-2 ${columns ?? `grid-cols-2 sm:gap-3 ${count >= 5 ? 'md:grid-cols-3' : ''} ${cols}`}`}>{children}</div>
}

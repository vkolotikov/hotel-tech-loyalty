import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { Tipped } from './InfoTip'
import { TONE_CHIP, type Tone } from './tones'

export type { Tone }

/**
 * A figure with its label and a short fact beside it; a link when `to` is set. Compact since 2026-11-29 ("minimize
 * copy"): the icon at the start, the label over the figure, so a row of figures takes half the height it did. `hint`
 * is for a fact that is data ("of 8 h", "2 late"); the sentence of what the figure counts is `tip`: a bubble over the
 * tile on hover, focus and tap (so a phone reaches it too), and a link's own tooltip.
 */
export function StatTile({ label, value, hint, tip, icon: Icon, tone = 'neutral', to }: {
  label: string
  value: ReactNode
  hint?: ReactNode
  tip?: string
  icon?: LucideIcon
  tone?: Tone
  to?: string
}) {
  const body = (
    <div className="flex min-w-0 items-center gap-3">
      {Icon && <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONE_CHIP[tone]}`}><Icon size={17} /></span>}
      <div className="min-w-0 flex-1">
        {/* Two lines before an ellipsis: on a phone's half-width tile a label still says what it counts. */}
        <p className="line-clamp-2 break-words text-xs font-medium leading-snug text-a-text-2" title={label}>{label}</p>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="shrink-0 font-a-display text-2xl leading-tight text-a-text">{value}</span>
          {hint !== undefined && hint !== null && hint !== '' && <span className="min-w-0 text-xs leading-snug text-a-text-2">{hint}</span>}
        </p>
      </div>
    </div>
  )
  const box = 'block min-w-0 rounded-2xl border border-a-border bg-a-surface px-3.5 py-3 shadow-a-sm'
  return to
    ? <Link to={to} title={tip} className={`${box} transition-colors hover:border-a-accent/40 focus-visible:outline-2 focus-visible:outline-a-accent`}>{body}</Link>
    : tip
      ? <Tipped as="div" text={tip} data-stat-tip="" className={box}>{body}</Tipped>
      : <div className={box}>{body}</div>
}

/** A row of figures: two across on a phone, as many as fit on a wide screen (at most six). */
export function StatRow({ label, count, children }: { label?: string; count: number; children: ReactNode }) {
  const cols = count >= 6 ? 'lg:grid-cols-6' : count === 5 ? 'lg:grid-cols-5' : count === 4 ? 'lg:grid-cols-4' : count === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
  return <div role="group" aria-label={label} className={`grid grid-cols-2 gap-2 sm:gap-3 ${count >= 5 ? 'md:grid-cols-3' : ''} ${cols}`}>{children}</div>
}

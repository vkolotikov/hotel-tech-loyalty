import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { InfoTip } from './InfoTip'

/**
 * A Time Planner page: its header and its body, with the frame's gutters (16 px on a phone). Since 2026-11-29 (owner:
 * "minimize copy … more icons … clean") the header is one compact row — the area's icon, the title, a short `fact`
 * that is data (the day shown, the period), an (i) holding `line` (the sentence of what the page is for), and the
 * page's actions at the end; `below` under it. `wide` lets a board or a split view use the whole width. The title is a
 * size smaller on a phone (24 px) and may take two lines there, so a long name in another language is never cut.
 */
export function Page({ title, line, fact, icon: Icon, actions, below, wide = false, children }: {
  title: string
  line?: string
  fact?: ReactNode
  icon?: LucideIcon
  actions?: ReactNode
  below?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={`mx-auto w-full space-y-4 px-4 py-4 lg:px-6 lg:py-5 ${wide ? 'max-w-none' : 'max-w-6xl'}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* The title keeps at least 16rem of the row: on a phone a button with words goes under it rather than squeeze it
            (an icon alone still fits beside it), and a name too long for one line there takes two, never an ellipsis. */}
        <div className="flex min-w-[min(16rem,100%)] max-w-full flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <div className="flex min-w-0 max-w-full items-center gap-2.5">
            {Icon && <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-a-surface-2 text-a-text"><Icon size={18} /></span>}
            <h1 title={title} className="min-w-0 font-a-display text-2xl font-normal leading-tight text-a-text max-sm:line-clamp-2 max-sm:break-words sm:truncate sm:text-[28px] lg:text-[30px]">{title}</h1>
            {line && <InfoTip text={line} />}
          </div>
          {fact !== undefined && fact !== null && fact !== '' && <p data-page-fact="" className="min-w-0 text-sm font-medium text-a-text-2">{fact}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {below && <div className="w-full min-w-0">{below}</div>}
      </header>
      {children}
    </div>
  )
}

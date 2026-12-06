import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { InfoTip } from './InfoTip'

/**
 * A CRM page: its header and its body, with the frame's gutters (16 px on a phone). Round 5 (owner 2026-11-12, "minimize
 * copy … more icons"): one compact row — the area's icon, the title, an (i) holding `line` (what the page is for), and the
 * page's actions at the end; `below` (a page's chips) under it. `wide` lets a board or a split view use the whole width;
 * `flush` drops the body's gutters for a page that fills the screen (the inbox). Round 6: `bare` leaves the header row
 * out for a page whose first panel carries its own heading (the home screen's hero holds the `h1`). Owner 2026-12-06
 * ("all pages need to be full width"): every page takes the screen's width; `wide` is kept for its callers and changes
 * nothing. What must not stretch (a form's fields, a long text) keeps its own measure inside the page.
 */
export function Page({ title, line, icon: Icon, actions, below, flush = false, bare = false, children }: {
  title: string
  line?: string
  icon?: LucideIcon
  actions?: ReactNode
  below?: ReactNode
  wide?: boolean
  flush?: boolean
  bare?: boolean
  children: ReactNode
}) {
  const box = `mx-auto w-full ${flush ? 'flex h-full min-h-0 flex-col gap-3 px-3 py-3 lg:px-4' : 'space-y-4 px-4 py-4 lg:px-6 lg:py-5'} max-w-none`
  if (bare) return <div className={box}>{children}</div>
  return (
    <div className={box}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* The title keeps at least 12rem: on a phone the actions wrap under it rather than squeeze it to nothing. */}
        <div className="flex min-w-[12rem] flex-1 items-center gap-2.5">
          {Icon && <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-a-surface-2 text-a-text"><Icon size={18} /></span>}
          <h1 className="min-w-0 truncate font-a-display text-[28px] font-normal leading-tight text-a-text lg:text-[30px]">{title}</h1>
          {line && <InfoTip text={line} />}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {below && <div className="w-full min-w-0">{below}</div>}
      </header>
      {children}
    </div>
  )
}

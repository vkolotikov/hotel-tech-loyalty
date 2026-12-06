import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CloudOff, PartyPopper, RotateCw } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { errorKey } from '../lib/errors'
import { saidAsNotLoaded } from './homeLogic'
import { hasMore } from './todayLogic'
import { TONE_CHIP, type Tone } from '../ui/tones'

/** The home screen's shared pieces (round 6): a row, its icon and lines, "all clear", "show all", a module's own states. */

export const TEXT_LINK = 'inline-flex items-center gap-1 rounded-sm text-sm font-medium text-a-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-a-accent'
export const ROW = 'flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-a-accent sm:px-4'
/** Every module's card (with the card's `fill`: as tall as its cell): it lifts a little under the pointer. */
export const MODULE = 'crm-home-lift'
/**
 * A figure of the home screen: the workspace's display face. Its size is always given in pixels (`text-[24px]`, never
 * `text-2xl`): the full admin's mood typography still reaches the named sizes from `text-xl` up inside this workspace
 * and would set some figures in another face than their neighbours.
 */
export const FIGURE = 'font-a-display tabular-nums text-a-text'

/** A row's icon in its tone's chip. */
export function Chip({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) {
  return <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={15} /></span>
}

/** A row's two lines: the name, then one fact, each cut to the width. */
export function Lines({ title, line }: { title: string; line?: string | null }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-a-text">{title}</span>
      {line && <span className="block truncate text-xs text-a-text-2">{line}</span>}
    </span>
  )
}

/**
 * Nothing in a list: its mark, a short word and none of the other lists' figures — in the middle of whatever room the
 * card has. `children` is the one thing to do about it, where there is one (an empty "New leads" offers adding one).
 */
export function AllClear({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-6 text-center">
      <span aria-hidden className={`grid h-10 w-10 place-items-center rounded-full ${TONE_CHIP.success}`}><PartyPopper size={18} /></span>
      <p className="text-sm text-a-text-2">{title}</p>
      {children}
    </div>
  )
}

/** "Show all" under a list whose server count is more than its rows. */
export function ShowAll({ to, total, shown }: { to: string; total: number; shown: number }) {
  const { t } = useTranslation()
  if (!hasMore(total, shown)) return null
  return (
    <div className="mt-auto border-t border-a-border px-4 py-2">
      <Link to={to} className={TEXT_LINK}>{t('crm.today.show_all', 'Show all {{count}}', { count: total })}<ArrowRight size={14} aria-hidden /></Link>
    </div>
  )
}

/**
 * One module's own three states, so that a read that fails takes only its module down: `skeleton` (the module's final
 * shape, quiet) while it loads; when it failed a quiet mark, one sentence and "Try again" in the middle of the module's
 * room (`boxed`: inside a dashed frame, for a module that has no card of its own); else what it shows. The sentence is
 * "could not be loaded" unless the failure is one the person can act on (`saidAsNotLoaded`). Several modules may read
 * one endpoint and fail together, so the state is a polite status, never three alerts at once.
 */
export function ModuleState({ loading, error, onRetry, skeleton, boxed = false, children }: {
  loading: boolean; error: unknown; onRetry: () => void; skeleton: ReactNode; boxed?: boolean; children: ReactNode
}) {
  const { t } = useTranslation()
  if (loading) return <div role="status" aria-label={t('crm.common.loading', 'Loading…')}>{skeleton}</div>
  if (error) {
    const key = errorKey(error)
    const sentence = saidAsNotLoaded(key)
      ? t('crm.today.not_loaded', 'This could not be loaded just now.')
      : t(key, t('crm.errors.unknown', 'Something went wrong. Please try again.'))
    return (
      <div role="status" data-module-failed className={`flex flex-1 flex-col items-center justify-center gap-2 px-4 py-6 text-center ${boxed ? 'rounded-2xl border border-dashed border-a-border' : ''}`}>
        <span aria-hidden className={`grid h-10 w-10 place-items-center rounded-full ${TONE_CHIP.neutral}`}><CloudOff size={18} /></span>
        <p className="text-sm text-a-text-2">{sentence}</p>
        <button type="button" onClick={onRetry} className={TEXT_LINK}><RotateCw size={13} aria-hidden />{t('crm.common.retry', 'Try again')}</button>
      </div>
    )
  }
  return <>{children}</>
}

/** Quiet rows the height of a list's rows. */
export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2 p-4">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
}

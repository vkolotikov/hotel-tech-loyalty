import { useTranslation } from 'react-i18next'
import { ArrowUpRight, CheckCircle2, Circle, FileText, PencilLine, type LucideIcon } from 'lucide-react'
import { Pill } from '../ui/Pill'
import type { Evidence, FieldState } from './salesProfile'
import '../settings/settings.css'

/** Where a value comes from: the pages, files and answers it was read from, each a link where it has an address. */
export function EvidenceList({ sources }: { sources: Evidence[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-a-text-2">
      {sources.map((source, index) => (
        <li key={`${source.type}:${source.url ?? source.title}:${index}`} className="min-w-0 [overflow-wrap:anywhere]">
          {source.url
            ? <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1 text-a-accent-text hover:underline">
              <ArrowUpRight size={12} aria-hidden className="mt-0.5 shrink-0" />{source.title}
            </a>
            : <span className="inline-flex items-start gap-1"><FileText size={12} aria-hidden className="mt-0.5 shrink-0" />{source.title}</span>}
        </li>
      ))}
    </ul>
  )
}

/**
 * How much of something is filled, as a ring that grows when it is first drawn (settings.css; it stands at its value
 * under reduced motion). The figure inside is the page's own text; the ring itself is decoration.
 */
export function ProgressRing({ percent, complete, children }: { percent: number; complete: boolean; children: React.ReactNode }) {
  return (
    <span className="relative grid h-14 w-14 shrink-0 place-items-center">
      <svg viewBox="0 0 36 36" aria-hidden className="absolute inset-0 h-full w-full -rotate-90">
        <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3" className="stroke-a-surface-2" />
        <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3" strokeLinecap="round" pathLength={100} strokeDasharray="100"
          strokeDashoffset={100 - Math.max(0, Math.min(100, percent))}
          className={`crm-set-ring ${complete ? 'stroke-a-st-confirmed' : 'stroke-a-accent'}`} />
      </svg>
      <span className="relative text-xs font-semibold tabular-nums text-a-text">{children}</span>
    </span>
  )
}

/** A thin bar of the same: how far a group is filled. Decoration; the count beside it says the same in figures. */
export function ProgressBar({ percent, complete, className = '' }: { percent: number; complete: boolean; className?: string }) {
  const width = Math.max(0, Math.min(100, percent))
  return (
    <span aria-hidden className={`block h-1 overflow-hidden bg-a-surface-2 ${className}`}>
      {/* A width in whole steps of 5 %, so the classes exist (no inline style): the count beside the bar is exact. */}
      <span className={`crm-set-bar block h-full rounded-r-full ${BAR_WIDTH[Math.round(width / 5)]} ${complete ? 'bg-a-st-confirmed' : 'bg-a-accent'}`} />
    </span>
  )
}

const BAR_WIDTH = ['w-0', 'w-[5%]', 'w-[10%]', 'w-[15%]', 'w-[20%]', 'w-[25%]', 'w-[30%]', 'w-[35%]', 'w-[40%]', 'w-[45%]', 'w-[50%]', 'w-[55%]', 'w-[60%]',
  'w-[65%]', 'w-[70%]', 'w-[75%]', 'w-[80%]', 'w-[85%]', 'w-[90%]', 'w-[95%]', 'w-full'] as const

const MARK: Record<FieldState, { icon: LucideIcon; colour: string }> = {
  filled: { icon: CheckCircle2, colour: 'text-a-st-confirmed' },
  planner: { icon: CheckCircle2, colour: 'text-a-st-progress' },
  brand: { icon: CheckCircle2, colour: 'text-a-st-progress' },
  edited: { icon: PencilLine, colour: 'text-a-st-pending' },
  empty: { icon: Circle, colour: 'text-a-text-2/60' },
}

/** A field's state as a small mark before its label; the word is its tooltip and what a screen reader hears. */
export function StateMark({ state }: { state: FieldState }) {
  const { t } = useTranslation()
  const { icon: Icon, colour } = MARK[state]
  const word = t(`crm.sales.profile.state.${state}`)
  return (
    <span className={`inline-flex shrink-0 ${colour}`} title={word} data-state={state}>
      <Icon size={14} aria-hidden />
      <span className="sr-only">{word}</span>
    </span>
  )
}

/** The states that need a word in sight: where an inherited value comes from, and that an edit is not saved yet. */
export function StatePill({ state }: { state: FieldState }) {
  const { t } = useTranslation()
  if (state === 'edited') return <Pill tone="pending">{t('crm.sales.profile.state_short.edited')}</Pill>
  if (state === 'planner') return <Pill tone="neutral">{t('crm.sales.profile.planner')}</Pill>
  if (state === 'brand') return <Pill tone="neutral">{t('crm.sales.profile.state_short.brand')}</Pill>
  return null
}

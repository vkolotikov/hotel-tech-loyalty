import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PartyPopper, X } from 'lucide-react'
import { useRecognition } from '../lib/queries'
import type { Recognition } from '../lib/types'
import { PlaceChip } from './parts'
import { recapOf, type Recap } from './winsLogic'

/** Where this device keeps the week whose recap was closed (that week's Monday). */
const KEY = 'time:recap-closed'

/** A device that keeps nothing (a private window, storage blocked) is simply shown the recap again. */
function closedWeek(): string | null {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/**
 * Last week in short, on My day for the first days of a new week (2026-11-28, the second release): what I earned and
 * where I came, the winners, the team's whole, and the way to the past weeks. Closing it is remembered on this device
 * for the week; whether there is anything to tell and for how long is `recapOf`'s, over the server's own answer.
 */
export function WeekRecap() {
  const { data } = useRecognition()
  const [closed, setClosed] = useState<string | null>(closedWeek)
  const recap = recapOf(data, closed)
  if (!data || !recap) return null
  const close = () => {
    setClosed(recap.week)
    try {
      window.localStorage.setItem(KEY, recap.week)
    } catch {
      // Not kept: it shows again on the next visit.
    }
  }
  return <WeekRecapView data={data} recap={recap} onClose={close} />
}

export function WeekRecapView({ data, recap, onClose }: { data: Recognition; recap: Recap; onClose: () => void }) {
  const { t } = useTranslation()
  const mine = recap.mine
  return (
    <section aria-label={t('time.wins.recap.title', 'Last week in short')} data-recap={recap.week}
      className="relative rounded-2xl border p-4 shadow-a-sm time-gold-border time-gold-wash animate-a-rise">
      <button type="button" onClick={onClose} aria-label={t('time.common.close', 'Close')}
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg text-a-text-2 hover:bg-a-surface-2 hover:text-a-text">
        <X size={16} aria-hidden />
      </button>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pr-8">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl time-gold-fill"><PartyPopper size={19} /></span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide time-gold-text">{t('time.wins.recap.title', 'Last week in short')}</p>
            <p className="font-a-display text-lg leading-snug text-a-text">
              {!mine ? t('time.wins.recap.fresh', 'A new week, a fresh start')
                : mine.rank !== null && mine.of !== null
                  ? t('time.wins.recap.mine_place', 'You earned {{count}} points: place {{rank}} of {{of}}', { count: mine.points, rank: mine.rank, of: mine.of })
                  : t('time.wins.recap.mine', 'You earned {{count}} points', { count: mine.points })}
            </p>
          </div>
        </div>
        {recap.winners.length > 0 && (
          <ol className="flex flex-wrap items-center gap-1.5" aria-label={t('time.wins.recap.winners', 'Last week’s winners')}>
            {recap.winners.map(row => <PlaceChip key={row.person} flags={data} row={row} />)}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {recap.team !== null && <span className="text-a-text-2">{t('time.wins.past.team', 'The team: {{count}} points', { count: recap.team })}</span>}
          <Link to="/time/wins?span=past" className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-a-accent-text">
            {t('time.wins.span.past', 'Past weeks')}<ArrowRight size={15} aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  )
}

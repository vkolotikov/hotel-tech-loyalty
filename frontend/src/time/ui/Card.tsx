import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { InfoTip } from './InfoTip'
import { TONE_CHIP, type Tone } from './tones'

/**
 * A raised card: a title with its icon (in a tone's chip when `tone` is set), an action at the end of its row, then its
 * body. Since 2026-11-29 ("minimize copy") `description`, the sentence of what the card holds, is an (i) beside the
 * title; `hint` is a short fact shown after it ("2 of 11", "3 tasks · 2 h").
 */
export function Card({ title, description, hint, icon: Icon, tone, action, padded = true, className = '', children }: {
  title?: string
  description?: string
  hint?: ReactNode
  icon?: LucideIcon
  tone?: Tone
  action?: ReactNode
  padded?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`min-w-0 rounded-2xl border border-a-border bg-a-surface shadow-a-sm ${className}`}>
      {(title || action) && (
        <div className="flex min-h-12 items-center gap-2.5 border-b border-a-border px-4 py-2">
          {Icon && (tone
            ? <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={15} /></span>
            : <Icon size={16} aria-hidden className="shrink-0 text-a-text-2" />)}
          {title && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <h2 className="min-w-0 truncate text-sm font-semibold text-a-text">{title}</h2>
              {description && <InfoTip text={description} />}
              {hint !== undefined && hint !== null && hint !== '' && <span data-card-hint="" className="min-w-0 truncate text-xs text-a-text-2">{hint}</span>}
            </div>
          )}
          {action && <div className="ml-auto flex shrink-0 items-center gap-1.5">{action}</div>}
        </div>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  )
}

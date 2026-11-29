import type { ButtonHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'

/**
 * An action shown as its icon alone (owner 2026-11-29, "more icons, minimal copy"): its name is the tooltip and what a
 * screen reader reads. `tone` colours it (the AI's violet, danger for remove); `to` makes it a link; `pressed` makes it
 * a switch that stays lit while on.
 */
export function IconButton({ icon: Icon, label, tone = 'neutral', size = 'md', to, pressed, className = '', ...rest }: {
  icon: LucideIcon
  label: string
  tone?: 'neutral' | 'accent' | 'ai' | 'danger'
  size?: 'sm' | 'md'
  to?: string
  pressed?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  const box = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'
  const colour = pressed ? 'bg-a-accent/15 text-a-accent-text'
    : tone === 'danger' ? 'text-a-danger hover:bg-a-danger/10'
      : tone === 'accent' ? 'text-a-accent-text hover:bg-a-accent/10'
        : tone === 'ai' ? 'time-ai-text hover:bg-a-surface-2'
          : 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text'
  const cls = `inline-grid ${box} shrink-0 place-items-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-a-accent disabled:cursor-not-allowed disabled:opacity-40 ${colour} ${className}`
  const icon = <Icon size={size === 'sm' ? 15 : 17} aria-hidden />
  if (to) return <Link to={to} aria-label={label} title={label} className={cls}>{icon}</Link>
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} className={cls} {...rest}>{icon}</button>
}

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { COUNT_MS, countAt, fillOf, motionOk, staggerDelay } from '../lib/motion'
import '../today/home.css'

/**
 * The pieces of the CRM that move (round 6, 2026-12-05): a figure that counts up, a ring and a bar that grow from
 * nothing, the live dot, a card that rises in its turn. Their styles are today/home.css's `crm-home-*` classes; a device
 * that asked for less motion gets each in its final state (the frame's rule, the stylesheet's own block, `motionOk()`).
 */

/**
 * A figure that counts up to its value when it appears. The element's own text is always the final figure (what a
 * test, a screen reader and a device without motion get); the count is written over it for under a second and ends on it.
 */
export function CountUp({ value, format = String, duration = COUNT_MS }: { value: number; format?: (n: number) => string; duration?: number }) {
  const node = useRef<HTMLSpanElement>(null)
  const text = format(value)
  useLayoutEffect(() => {
    // React's own text node is written to (never replaced), so a later render still finds it.
    const leaf = node.current?.firstChild
    if (!leaf) return
    leaf.nodeValue = text
    if (!motionOk() || !Number.isFinite(value) || value === 0) return
    let frame = 0
    const started = performance.now()
    const tick = (now: number) => {
      const progress = (now - started) / duration
      leaf.nodeValue = progress >= 1 ? text : format(countAt(value, progress))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    leaf.nodeValue = format(0)
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame); leaf.nodeValue = text }
    // `format` is the caller's own wording of the same figure; a new one would restart the count for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, duration, text])
  return <span ref={node}>{text}</span>
}

const RING_TONE = { accent: 'crm-home-ring-accent', ai: 'crm-home-ring-ai', success: 'crm-home-ring-success' } as const

/**
 * A ring filled to `value` per cent, with what it says in the middle. The fill is the stylesheet's (pathLength 100, so
 * the dash offset is the part still empty) and grows from nothing; `label` is what a screen reader hears.
 */
export function Ring({ value, size = 72, stroke = 7, label, tone = 'accent', children }: {
  value: number; size?: number; stroke?: number; label: string; tone?: keyof typeof RING_TONE; children?: ReactNode
}) {
  const r = (size - stroke) / 2
  const filled = fillOf(value)
  return (
    <span role="img" aria-label={label} className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="crm-home-ring-track" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" pathLength={100} strokeDasharray="100"
          strokeDashoffset={100 - filled} className={`crm-home-ring-value ${RING_TONE[tone]}`} />
      </svg>
      <span aria-hidden className="absolute inset-0 grid place-items-center">{children}</span>
    </span>
  )
}

const BAR_TONE = { accent: 'crm-home-bar-accent', ai: 'crm-home-bar-ai', success: 'crm-home-bar-success', danger: 'crm-home-bar-danger', muted: 'crm-home-bar-muted' } as const
export type BarTone = keyof typeof BAR_TONE

/** A track with its fill growing from nothing to `pct` per cent. Decoration: the figure is said in words beside it. */
export function GrowBar({ pct, tone = 'accent', delay = 0, className = '' }: { pct: number; tone?: BarTone; delay?: number; className?: string }) {
  return (
    <span aria-hidden className={`block h-2 overflow-hidden rounded-full bg-a-surface-2 ${className}`}>
      <span className={`block h-full rounded-full crm-home-grow ${BAR_TONE[tone]}`} style={{ width: `${fillOf(pct)}%`, animationDelay: `${delay}ms` }} />
    </span>
  )
}

/** The dot of something live: it pulses (a ring that fades out) unless motion is off. Decoration only. */
export function LiveDot({ tone = 'success', className = '' }: { tone?: 'success' | 'danger' | 'pending'; className?: string }) {
  return <span aria-hidden data-tone={tone} className={`crm-home-live ${className}`} />
}

/** A block that rises in its turn: the `index`-th of its row waits a little longer. */
export function Rise({ index = 0, className = '', style, children, ...rest }: {
  index?: number; className?: string; style?: CSSProperties; children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return <div {...rest} className={`animate-a-rise ${className}`} style={{ ...style, animationDelay: `${staggerDelay(index)}ms` }}>{children}</div>
}

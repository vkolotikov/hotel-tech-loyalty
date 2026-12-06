/**
 * The arithmetic of the CRM's motion (round 6, 2026-12-05), pure so it can be tested: whether the device lets things
 * move, how far a count has got, how wide a bar is, how long a card waits before it rises. The components
 * (ui/motion.tsx, today/*) only draw what these say; none of it runs for someone who asked their device for less motion.
 */

/** Whether the device lets things move (true where it cannot be asked: a test, an old browser). */
export function motionOk(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A quick start and a soft landing, 0 → 1. */
export function easeOut(progress: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 1))
  return 1 - (1 - p) ** 3
}

/** A count on its way from 0 to `value` at `progress` (0 → 1): whole numbers, the value itself at the end. */
export function countAt(value: number, progress: number): number {
  if (!(progress < 1)) return value
  return Math.round(value * easeOut(progress))
}

/** How long a figure counts for, in milliseconds. */
export const COUNT_MS = 800

/** A bar's or a ring's fill in per cent: what it shows of `pct`, never past its track. */
export function fillOf(pct: number | null | undefined): number {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return 0
  return Math.min(100, Math.max(0, Math.round(pct)))
}

/** A card's wait before it rises, in milliseconds: 60 ms apart, the wait capped at the tenth. */
export function staggerDelay(index: number, step = 60): number {
  return Math.min(Math.max(0, Math.floor(index)), 10) * step
}

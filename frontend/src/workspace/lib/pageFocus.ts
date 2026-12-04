import { useEffect, useRef, type RefObject } from 'react'

/**
 * After a route change the link that led to the page may be gone with the page it was on; the keyboard would then
 * start again from the top of the document. Every workspace frame hands the focus to its page instead.
 *
 * Focus only, never a scroll (2026-12-04): a focused `<main>` taller than the window is scrolled to the window's top
 * by the browser, and whatever the frame draws above it went out of sight. HexaTech Content opened 110 px down for a
 * new organisation (its first redirect, with the top bar and the "not set up yet" notice above the page), hiding the
 * bar and the trial notice in it. One function and one hook for the five frames, so none keeps a copy without it.
 */
export function focusPage(
  main: Pick<HTMLElement, 'focus'> | null | undefined,
  doc: { activeElement: unknown; body: unknown } | undefined = typeof document === 'undefined' ? undefined : document,
): boolean {
  // Something still holds the focus (the rail's link, a field): leave it there.
  if (!main || !doc || doc.activeElement !== doc.body) return false
  main.focus({ preventScroll: true })
  return true
}

/** The frame's effect: nothing on arrival (the page has not been left yet), `focusPage` on every route after it. */
export function usePageFocus(main: RefObject<HTMLElement | null>, pathname: string): void {
  const arrived = useRef(false)
  useEffect(() => {
    if (!arrived.current) { arrived.current = true; return }
    focusPage(main.current)
  }, [pathname, main])
}

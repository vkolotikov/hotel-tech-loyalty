import type { Box } from './timePick'

/** What clips a pop-up under a box: the nearest ancestor that scrolls or hides its overflow, cut to the window. */
export function clipOf(el: HTMLElement): Box {
  const page: Box = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight }
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) {
      const r = node.getBoundingClientRect()
      return { left: Math.max(page.left, r.left), top: Math.max(page.top, r.top), right: Math.min(page.right, r.right), bottom: Math.min(page.bottom, r.bottom) }
    }
  }
  return page
}

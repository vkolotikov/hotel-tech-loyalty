/**
 * Where an (i)'s bubble goes sideways (2026-11-29): it starts at the button's left edge (or ends at its right edge),
 * and is pushed back inside the page when that would run over an edge — on a phone an (i) beside a long title sits
 * near the right edge. Answers the bubble's `left` in pixels, measured from the button's own left edge.
 */
export function tipLeft(anchor: { left: number; right: number }, width: number, page: number, align: 'left' | 'right' = 'left', gutter = 8): number {
  const wanted = align === 'right' ? anchor.right - width : anchor.left
  // A bubble wider than the page keeps to the left gutter (its own max-width stops that from happening in practice).
  const clamped = Math.max(gutter, Math.min(wanted, page - width - gutter))
  return Math.round(clamped - anchor.left)
}

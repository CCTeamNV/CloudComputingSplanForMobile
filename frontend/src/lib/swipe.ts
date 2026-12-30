/** 1 = next (swipe left), -1 = previous, 0 = no swipe: too short, or a scroll that drifts sideways (#86). */
export const swipeStep = (dx: number, dy: number): -1 | 0 | 1 =>
  Math.abs(dx) <= 60 || Math.abs(dx) < 2 * Math.abs(dy) ? 0 : dx < 0 ? 1 : -1

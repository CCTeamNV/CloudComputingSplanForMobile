import { expect, test } from 'vitest'
import { swipeStep } from './swipe'

test('horizontal swipes change the day, scrolling with sideways drift does not', () => {
  expect(swipeStep(-120, 10)).toBe(1)
  expect(swipeStep(120, -30)).toBe(-1)
  expect(swipeStep(40, 0)).toBe(0) // too short
  expect(swipeStep(80, -300)).toBe(0) // scrolling down with the thumb
  expect(swipeStep(-100, 90)).toBe(0) // diagonal
})

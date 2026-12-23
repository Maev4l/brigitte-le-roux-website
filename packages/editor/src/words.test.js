import { test, expect } from 'vitest'
import { amount } from './words.js'

test.each([
  [{ count: 6, pageCount: 2 }, '6 changements sur 2 pages'],
  [{ count: 1, pageCount: 1 }, '1 changement sur 1 page'],
  [{ count: 6, pageCount: null }, '6 changements'],
  [{ count: 6 }, '6 changements'],
])('the amount of %o', (publication, words) => {
  expect(amount(publication)).toBe(words)
})

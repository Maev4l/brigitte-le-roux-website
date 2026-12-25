import { test, expect } from 'vitest'
import { amount } from './words.js'

test.each([
  [{ count: 6, pageCount: 2 }, '6 changements sur 2 pages'],
  [{ count: 1, pageCount: 1 }, '1 changement sur 1 page'],
  [{ count: 6, pageCount: null }, '6 changements'],
  [{ count: 6 }, '6 changements'],
  [{ count: 3, pageCount: 1 }, '3 changements sur 1 page'],
  // Files are not pages: a publication of files only has none to count.
  [{ count: 1, pageCount: 0 }, '1 changement'],
])('the amount of %o', (publication, words) => {
  expect(amount(publication)).toBe(words)
})

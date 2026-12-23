import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { states } from './index.js'

test('development states are gathered, each with an id, a label and props', () => {
  expect(states.length).toBeGreaterThan(0)
  const ids = states.map((s) => s.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toContain('accueil')
  for (const s of states) {
    expect(typeof s.label).toBe('string')
    expect(s.props).toBeTypeOf('object')
  }
})

test('the states glob leaves out its own index and the test files', () => {
  const source = readFileSync('src/dev/states/index.js', 'utf8')
  expect(source).toContain("'!./index.js'")
  expect(source).toContain("'!./*.test.js'")
})

// A publication empties the draft: the sample of a later request must not list what was
// just published, or the screen reads as if publishing had not worked.
test('after a publication, a new request shows only its own changes', () => {
  const { state } = states.find((s) => s.id === 'publie-puis-demande').props
  expect(state.publications).toHaveLength(1)
  expect(state.panel.count).toBe(6)
  expect(state.panel.pageCount).toBe(6)
  expect(state.panel.pages.map((p) => p.title)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Publication ${n}`))
  expect(state.messages.at(-1).text).toBe("C'est prêt. Vérifiez ci-dessous.")
})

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

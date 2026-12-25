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

const byId = (id) => states.find((s) => s.id === id)?.props.state

test('every case of replaced, deleted and unfinished files can be looked at', () => {
  const ids = states.map((s) => s.id)
  for (const id of ['fichier-question', 'fichier-remplace', 'image-remplacee', 'fichier-autre-nom', 'fichier-supprime', 'fichier-echec', 'fichier-publie', 'a-terminer', 'a-terminer-plusieurs']) {
    expect(ids, id).toContain(id)
  }
})

test('UI-3: the assistant asks before replacing, and names the page', () => {
  const said = byId('fichier-question').messages.map((m) => m.text)
  expect(said).toContain('Un fichier paper.pdf est déjà sur le site, à la page Publications. Voulez-vous le remplacer par celui-ci ?')
})

test('UI-8: the assistant says the name of the new file, which is in the list', () => {
  const { messages, panel } = byId('fichier-autre-nom')
  expect(messages.map((m) => m.text)).toContain("C'est préparé. Pour garder les deux, le nouveau fichier s'appellera article-2.pdf sur le site.")
  expect([panel.count, panel.pageCount]).toEqual([3, 1])
  const added = panel.pages.find((p) => p.id === 'files').locales[0].changes[0]
  expect(added.label).toBe('Nouveau fichier')
  expect(added.segments[0].text).toContain('article-2.pdf')
})

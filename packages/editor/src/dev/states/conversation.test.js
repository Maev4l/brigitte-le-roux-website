import { test, expect } from 'vitest'
import { states } from './index.js'

test('the conversation development states exist', () => {
  const ids = states.map((s) => s.id)
  for (const id of ['travail', 'question', 'longue', 'fichier-envoi', 'fichier-refuse', 'fichier-coupe', 'sans-reponse', 'limite']) {
    expect(ids, id).toContain(id)
  }
})

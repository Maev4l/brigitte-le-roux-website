import { test, expect } from 'vitest'
import { states } from './index.js'

test('the conversation development states exist', () => {
  const ids = states.map((s) => s.id)
  for (const id of ['travail', 'question', 'longue', 'fichier-envoi', 'fichier-refuse', 'fichier-coupe', 'sans-reponse', 'limite']) {
    expect(ids, id).toContain(id)
  }
})

// The state that shows the box full: more lines than it can hold, and a file with them.
test('one state has seven lines of text and an attached file', () => {
  const long = states.find((s) => s.id === 'message-long')
  expect(long.props.text.split('\n')).toHaveLength(7)
  expect(long.props.state.attachments).toHaveLength(1)
})

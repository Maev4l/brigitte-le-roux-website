import { test, expect } from 'vitest'
import { states } from './index.js'
import { messageFor } from '../../auth/messages.js'
import { SESSION_ENDED } from '../../useEditor.js'

test('the sign-in development states exist, one per message', () => {
  const ids = states.map((s) => s.id)
  for (const id of ['connexion', 'code', 'telephone', 'mot-de-passe-faux', 'code-faux', 'trop-d-essais', 'temps-ecoule', 'hors-ligne', 'compte-pas-pret']) {
    expect(ids, id).toContain(id)
  }
  for (const s of states.filter((s) => s.props.screen === 'sign-in')) {
    if (s.props.initial?.error) expect(messageFor(s.props.initial.error)).toBeTruthy()
  }
})

test('a development state shows the sign-in page after a session ended', () => {
  const found = states.find((s) => s.id === 'session-terminee')
  expect(found.props.screen).toBe('sign-in')
  expect(found.props.notice).toBe(SESSION_ENDED)
})

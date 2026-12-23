import { test, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Frame, DevApp } from './DevApp.jsx'

test('a state with screen sign-in shows the sign-in screen without header links', () => {
  render(<Frame screen="sign-in" notice="Votre session a expiré." />)
  expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Votre session a expiré.')
  expect(screen.getByRole('banner').querySelectorAll('a,button')).toHaveLength(0)
})

test('choosing another state in the bar opens or closes the confirmation with it', async () => {
  history.replaceState(null, '', '?etat=pret')
  render(<DevApp />)
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Changements : confirmation' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Changements : prêt', hidden: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('"Suite" gives the page the next state without a new frame, as an arriving answer does', async () => {
  history.replaceState(null, '', '?etat=pret-reponse')
  render(<DevApp />)
  const box = screen.getByRole('textbox', { name: 'Votre message' })
  expect(screen.getByRole('button', { name: 'Publier' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Suite' }))
  expect(screen.getByRole('button', { name: 'Publier' })).toBeEnabled()
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toBe(box)
  expect(screen.queryByRole('button', { name: 'Suite' })).toBeNull()
})

test('the settings states open the window, and the failing one says it could not save', async () => {
  history.replaceState(null, '', '?etat=reglages')
  const { unmount } = render(<DevApp />)
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  unmount()
  history.replaceState(null, '', '?etat=reglages-echec')
  render(<DevApp />)
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(screen.getByRole('alert')).toHaveTextContent("n'a pas pu être enregistré")
  expect(screen.getByRole('dialog', { name: 'Réglages' })).toBeInTheDocument()
})

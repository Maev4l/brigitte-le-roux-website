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
  await userEvent.click(screen.getByRole('button', { name: 'Panneau : confirmation' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Panneau : prêt', hidden: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

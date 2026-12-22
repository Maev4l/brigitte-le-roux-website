import { test, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SignIn } from './SignIn.jsx'

const fail = (code) => Promise.reject({ code })
const makeAuth = (over = {}) => ({
  signIn: vi.fn(async () => ({ step: 'code' })),
  confirm: vi.fn(async () => ({ step: 'done' })),
  ...over,
})

const fillFirst = async (password = 'secret') => {
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'a@b.fr')
  await userEvent.type(screen.getByLabelText('Mot de passe'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }))
}

test('the first screen is a real form that the browser can fill in', () => {
  const { container } = render(<SignIn auth={makeAuth()} onDone={() => {}} />)
  expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  const email = screen.getByLabelText('Adresse e-mail')
  const password = screen.getByLabelText('Mot de passe')
  expect(email).toHaveAttribute('autocomplete', 'username')
  expect(password).toHaveAttribute('autocomplete', 'current-password')
  expect(container.querySelector('form')).toContainElement(email)
  expect(container.querySelector('form')).toContainElement(password)
  expect(screen.getByText('Étape 1 sur 2')).toBeInTheDocument()
})

test('the second screen takes a code typed or pasted with a space, and sends it without', async () => {
  const auth = makeAuth()
  const onDone = vi.fn()
  render(<SignIn auth={auth} onDone={onDone} />)
  await fillFirst()
  expect(auth.signIn).toHaveBeenCalledWith('a@b.fr', 'secret')
  expect(await screen.findByRole('heading', { name: 'Le code de votre téléphone' })).toBeInTheDocument()
  const code = screen.getByLabelText('Code à 6 chiffres')
  expect(code).toHaveAttribute('inputmode', 'numeric')
  expect(code).toHaveAttribute('autocomplete', 'one-time-code')
  expect(code).not.toHaveAttribute('maxlength')
  await userEvent.click(code)
  await userEvent.paste('123 456')
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  expect(auth.confirm).toHaveBeenCalledWith('123456')
})

test('the first time, shows the QR code, the instructions and the key as text', async () => {
  const auth = makeAuth({ signIn: vi.fn(async () => ({ step: 'link-phone', uri: 'otpauth://totp/S:a?secret=ABCD EFGH', secret: 'ABCDEFGH' })) })
  render(<SignIn auth={auth} onDone={() => {}} />)
  await fillFirst()
  expect(await screen.findByRole('heading', { name: 'Reliez votre téléphone' })).toBeInTheDocument()
  expect(screen.getByText(/scannez ce dessin/)).toBeInTheDocument()
  expect(screen.getByRole('img', { name: /QR code/ }).tagName.toLowerCase()).toBe('svg')
  expect(screen.getByText('ABCD EFGH')).toBeInTheDocument()
  expect(screen.getByLabelText('Code à 6 chiffres affiché par l\'application')).toHaveAttribute('autocomplete', 'one-time-code')
})

test.each([
  ['wrong-credentials', "L'adresse ou le mot de passe n'est pas le bon. Vérifiez-les et réessayez.", 'Mot de passe'],
  ['too-many', "Trop d'essais. Attendez un quart d'heure, puis réessayez.", 'Mot de passe'],
  ['offline', 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.', 'Mot de passe'],
  ['not-ready', "Votre compte n'est pas encore prêt. Contactez le responsable du site.", 'Adresse e-mail'],
])('first screen, %s: announced, focus on the field', async (code, message, field) => {
  render(<SignIn auth={makeAuth({ signIn: vi.fn(() => fail(code)) })} onDone={() => {}} />)
  await fillFirst()
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.getByLabelText(field)).toHaveFocus()
  expect(screen.getByLabelText(field)).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Adresse e-mail')).toHaveValue('a@b.fr')
  if (code === 'wrong-credentials') expect(screen.getByLabelText('Mot de passe')).toHaveValue('')
})

test.each([
  ['wrong-code', "Ce code n'est pas le bon, ou il n'est plus valable. Attendez que l'application en affiche un nouveau, puis entrez-le."],
  ['too-many', "Trop d'essais. Attendez un quart d'heure, puis réessayez."],
  ['offline', 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.'],
])('second screen, %s: announced, focus on the code', async (code, message) => {
  render(<SignIn auth={makeAuth({ confirm: vi.fn(() => fail(code)) })} onDone={() => {}} />)
  await fillFirst()
  await userEvent.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.getByLabelText('Code à 6 chiffres')).toHaveFocus()
  if (code === 'wrong-code') expect(screen.getByLabelText('Code à 6 chiffres')).toHaveValue('')
})

test('too late on the second screen: back to the first, with the message', async () => {
  render(<SignIn auth={makeAuth({ confirm: vi.fn(() => fail('timed-out')) })} onDone={() => {}} />)
  await fillFirst()
  await userEvent.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent("Le temps est écoulé. Recommencez, s'il vous plaît.")
  expect(screen.getByLabelText('Adresse e-mail')).toHaveFocus()
  expect(screen.getByLabelText('Adresse e-mail')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Mot de passe')).not.toHaveAttribute('aria-invalid')
  expect(screen.getByLabelText('Mot de passe')).toHaveValue('')
})

test('an empty field is named, focused, and nothing is sent', async () => {
  const auth = makeAuth()
  render(<SignIn auth={auth} onDone={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Entrez votre adresse e-mail.')
  expect(screen.getByLabelText('Adresse e-mail')).toHaveFocus()
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'a@b.fr')
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Entrez votre mot de passe.')
  expect(screen.getByLabelText('Mot de passe')).toHaveFocus()
  expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('aria-invalid', 'true')
  expect(auth.signIn).not.toHaveBeenCalled()
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'x')
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Se connecter' }))
  expect(screen.getByRole('alert')).toHaveTextContent("Entrez le code à 6 chiffres que montre l'application.")
  expect(screen.getByLabelText('Code à 6 chiffres')).toHaveFocus()
  expect(auth.confirm).not.toHaveBeenCalled()
})

test('a notice from the page is announced', () => {
  render(<SignIn auth={makeAuth()} onDone={() => {}} notice="Votre session est terminée. Reconnectez-vous pour continuer." />)
  expect(screen.getByRole('alert')).toHaveTextContent('Votre session est terminée.')
})

test('a development state can start on a given screen with a message', () => {
  render(<SignIn auth={makeAuth()} onDone={() => {}} initial={{ step: 'code', error: 'wrong-code' }} />)
  expect(screen.getByRole('heading', { name: 'Le code de votre téléphone' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent("Ce code n'est pas le bon")
})

test('two quick clicks send once', async () => {
  const auth = makeAuth({ signIn: vi.fn(() => new Promise(() => {})) })
  render(<SignIn auth={auth} onDone={() => {}} />)
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'a@b.fr')
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'x')
  const button = screen.getByRole('button', { name: 'Continuer' })
  await userEvent.dblClick(button)
  expect(auth.signIn).toHaveBeenCalledTimes(1)
})

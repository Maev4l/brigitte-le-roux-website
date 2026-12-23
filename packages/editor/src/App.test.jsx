import { test, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App.jsx'

const emptyState = {
  version: 'v0',
  messages: [],
  attachments: [],
  busy: null,
  panel: null,
  limitReached: false,
}

const makeApi = (state = emptyState) => ({
  settings: vi.fn(async () => ({ enter: 'newline' })),
  saveSettings: vi.fn(async (next) => next),
  state: vi.fn(async () => state),
  sendMessage: vi.fn(async (_body, onEvent) => onEvent({ type: 'state', data: state })),
})
const signedIn = () => ({ status: vi.fn(async () => 'signed-in'), signOut: vi.fn(async () => {}) })

test('home screen shows the question, one sentence and the chat box, and nothing else', async () => {
  const { container } = render(<App api={makeApi()} auth={signedIn()} />)
  await screen.findByRole('heading', { name: /^Que voulez-vous changer sur votre site\s\?$/ })
  expect(
    screen.getByText(
      "Écrivez-le avec vos mots. Rien n'est publié avant que vous ayez vu le résultat et cliqué sur « Publier ».",
    ),
  ).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toBeInTheDocument()
  expect(container.querySelectorAll('h1,h2,h3,h4,h5,h6')).toHaveLength(1)
  expect(container.querySelectorAll('p')).toHaveLength(1)
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('the header has exactly three links or buttons', async () => {
  const auth = signedIn()
  render(<App api={makeApi()} auth={auth} />)
  await screen.findByRole('textbox', { name: 'Votre message' })
  const banner = screen.getByRole('banner')
  const controls = banner.querySelectorAll('a,button')
  expect([...controls].map((c) => c.textContent)).toEqual(['Voir le site', 'Réglages', 'Se déconnecter'])
  const site = screen.getByRole('link', { name: 'Voir le site' })
  expect(site).toHaveAttribute('target', '_blank')
  expect(site).toHaveAttribute('rel', 'noopener')
  await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }))
  expect(auth.signOut).toHaveBeenCalled()
})

test('shows the sign-in screen when not signed in', async () => {
  const auth = { status: async () => 'signed-out', signOut: async () => {} }
  render(<App api={makeApi()} auth={auth} />)
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Votre message' })).toBeNull()
})

test('shows the conversation and the changes when there is something to publish', async () => {
  const state = {
    ...emptyState,
    messages: [{ id: '1', from: 'user', text: 'Mon bureau a changé.', files: [], failed: false }],
    panel: { kind: 'draft', count: 2, pages: [], error: null, notice: null, publication: null },
  }
  render(<App api={makeApi(state)} auth={signedIn()} />)
  expect(await screen.findByText('Mon bureau a changé.')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Changements' })).toBeInTheDocument()
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(screen.queryByRole('heading', { name: /^Que voulez-vous changer sur votre site\s\?$/ })).toBeNull()
})

test('sending a message calls the api; "Envoyer" stays enabled when empty and an empty send does nothing', async () => {
  const api = makeApi()
  render(<App api={api} auth={signedIn()} />)
  const box = await screen.findByRole('textbox', { name: 'Votre message' })
  const send = screen.getByRole('button', { name: 'Envoyer' })
  expect(send).toBeEnabled()
  await userEvent.click(send)
  expect(api.sendMessage).not.toHaveBeenCalled()
  await userEvent.type(box, 'Bonjour')
  expect(send).toBeEnabled()
  await userEvent.click(send)
  await waitFor(() => expect(api.sendMessage).toHaveBeenCalled())
  expect(api.sendMessage.mock.calls[0][0]).toMatchObject({ text: 'Bonjour', fileIds: [] })
})

test('the sign-in screen has no header links', async () => {
  const auth = { status: async () => 'signed-out', signOut: async () => {} }
  render(<App api={makeApi()} auth={auth} />)
  await screen.findByRole('heading', { name: 'Connexion' })
  expect(screen.getByText('Mettre à jour mon site')).toBeInTheDocument()
  expect(screen.getByRole('banner').querySelectorAll('a,button')).toHaveLength(0)
})

test('after sending from the home screen, the message and the progress label stay visible', async () => {
  const api = makeApi()
  api.sendMessage = vi.fn(() => new Promise(() => {}))
  render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(await screen.findByText('Bonjour')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Je me mets au travail')
  expect(screen.queryByRole('heading', { name: /Que voulez-vous changer/ })).toBeNull()
})

test('UI-17: after a 401 the sign-in screen shows the notice, the text is kept, and signing in brings the conversation back', async () => {
  const api = makeApi()
  api.sendMessage = vi.fn().mockRejectedValueOnce(Object.assign(new Error('s'), { code: 'session' }))
  const auth = { ...signedIn(), signIn: vi.fn(async () => ({ step: 'code' })), confirm: vi.fn(async () => ({ step: 'done' })) }
  render(<App api={api} auth={auth} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Votre session est terminée. Reconnectez-vous pour continuer.')
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'a@b.c')
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'secret')
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }))
  await userEvent.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
  expect(await screen.findByRole('textbox', { name: 'Votre message' })).toHaveValue('Bonjour')
  expect(api.state).toHaveBeenCalledTimes(2)
  expect(api.state).toHaveBeenLastCalledWith({ open: true })
})

test('a busy answer is shown as an alert', async () => {
  const api = makeApi()
  api.sendMessage = vi.fn().mockRejectedValue(Object.assign(new Error('b'), { code: 'busy' }))
  render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(await screen.findByText(/déjà en cours de modification dans une autre fenêtre/)).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toHaveValue('Bonjour')
})

test('a problem sits in the chat box column, described by the box', async () => {
  const api = makeApi()
  api.sendMessage = vi.fn().mockRejectedValue(Object.assign(new Error('b'), { code: 'busy' }))
  render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  const alert = await screen.findByText(/déjà en cours de modification/)
  expect(alert.closest('form')).not.toBeNull()
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toHaveAccessibleDescription(/déjà en cours/)
})

test('a cut stream leaves the box empty and the page on the conversation', async () => {
  const api = makeApi()
  api.sendMessage = vi.fn().mockRejectedValue(Object.assign(new Error('c'), { code: 'cut' }))
  render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(screen.getByText('Bonjour')).toBeInTheDocument())
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toHaveValue('')
  expect(screen.queryByRole('heading', { name: /Que voulez-vous changer/ })).toBeNull()
})

test('an answer that fails leaves the request on the screen and does not move someone who scrolled up', async () => {
  const before = {
    ...emptyState,
    messages: [
      { id: '1', from: 'user', text: 'Mon bureau a changé.', files: [], failed: false },
      { id: '2', from: 'assistant', text: 'Fait.', files: [], failed: false },
    ],
  }
  const after = { ...before, version: 'v1', messages: [...before.messages, { id: '3', from: 'user', text: 'Bonjour', files: [], failed: true }] }
  const api = makeApi(before)
  let failAnswer
  api.sendMessage = vi.fn(() => new Promise((_, reject) => { failAnswer = reject }))
  const { container } = render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Bonjour')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  const log = container.querySelector('.log')
  Object.defineProperty(log, 'scrollHeight', { value: 1000 })
  Object.defineProperty(log, 'clientHeight', { value: 400 })
  Object.defineProperty(log, 'scrollTop', { value: 100, writable: true })
  fireEvent.scroll(log)

  let giveState
  api.state.mockImplementationOnce(() => new Promise((resolve) => { giveState = resolve }))
  await act(async () => failAnswer(Object.assign(new Error('m'), { code: 'model', streamed: true })))
  // The page is still asking what became of the message.
  expect(giveState).toBeDefined()
  expect(screen.queryByText('Bonjour')).toBeInTheDocument()
  await act(async () => giveState(after))
  expect(screen.getAllByText('Bonjour')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  expect(log.scrollTop).toBe(100)
})

test('a first load that fails says so and can be tried again', async () => {
  const api = makeApi()
  api.state = vi.fn().mockRejectedValueOnce(Object.assign(new Error('n'), { code: 'network' })).mockResolvedValue(emptyState)
  render(<App api={api} auth={signedIn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent(/connexion à Internet/)
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(await screen.findByRole('textbox', { name: 'Votre message' })).toBeInTheDocument()
})

const withPanel = {
  ...emptyState,
  messages: [{ id: '1', from: 'user', text: 'Mon bureau a changé.', files: [], failed: false }],
  panel: { kind: 'draft', count: 1, pages: [], error: null, notice: null, publication: null },
}

test('UI-12: while the assistant answers, Publier waits for the answer', async () => {
  const api = makeApi(withPanel)
  api.sendMessage = vi.fn(() => new Promise(() => {}))
  api.publish = vi.fn()
  render(<App api={api} auth={signedIn()} />)
  await userEvent.type(await screen.findByRole('textbox', { name: 'Votre message' }), 'Et le téléphone aussi.')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  const go = await screen.findByRole('button', { name: 'Publier' })
  await waitFor(() => expect(go).toBeDisabled())
  expect(screen.getByText('Attendez la fin de la réponse pour publier.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Tout abandonner' })).toBeDisabled()
})

test('a publish that never left says so with the changes, not under the chat box', async () => {
  const api = makeApi(withPanel)
  api.publish = vi.fn().mockRejectedValue(Object.assign(new Error('n'), { code: 'network' }))
  render(<App api={api} auth={signedIn()} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Publier' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/connexion à Internet/)
  expect(alert.closest('section')).toHaveAccessibleName('Changements')
  expect(alert.closest('form')).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Votre message' })).not.toHaveAccessibleDescription(/connexion/)
})

const openSettings = () => userEvent.click(screen.getByRole('button', { name: 'Réglages' }))

test('once "envoie le message" is saved, Enter sends from the home screen', async () => {
  const api = makeApi()
  render(<App api={api} auth={signedIn()} />)
  const box = await screen.findByRole('textbox', { name: 'Votre message' })
  await openSettings()
  await userEvent.click(screen.getByRole('radio', { name: /^envoie le message/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(api.saveSettings).toHaveBeenCalledWith({ enter: 'send' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.type(box, 'Bonjour{Enter}')
  await waitFor(() => expect(api.sendMessage).toHaveBeenCalledTimes(1))
  expect(api.sendMessage.mock.calls[0][0]).toMatchObject({ text: 'Bonjour' })
})

test('closing the window gives the focus back to "Réglages"', async () => {
  render(<App api={makeApi()} auth={signedIn()} />)
  await screen.findByRole('textbox', { name: 'Votre message' })
  await openSettings()
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Réglages' })).toHaveFocus()
})

test('"Réglages" is there when the first load failed', async () => {
  const api = { ...makeApi(), state: vi.fn(async () => { throw Object.assign(new Error('network'), { code: 'network' }) }) }
  render(<App api={api} auth={signedIn()} />)
  await screen.findByRole('button', { name: 'Réessayer' })
  await openSettings()
  expect(screen.getByRole('dialog', { name: 'Réglages' })).toBeInTheDocument()
})

test('a session that ends while saving shows the sign-in, and the window does not come back', async () => {
  const api = {
    ...makeApi(),
    state: vi.fn(async () => { throw Object.assign(new Error('network'), { code: 'network' }) }),
    saveSettings: vi.fn(async () => { throw Object.assign(new Error('session'), { code: 'session' }) }),
  }
  render(<App api={api} auth={signedIn()} />)
  await screen.findByRole('button', { name: 'Réessayer' })
  await openSettings()
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

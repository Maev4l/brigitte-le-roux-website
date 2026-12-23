import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useEditor } from './useEditor.js'

const base = { version: 'v0', messages: [], attachments: [], busy: null, panel: null, limitReached: false }
const user = (text) => ({ id: 'm1', from: 'user', text, files: [], failed: false })
const answered = { ...base, version: 'v1', messages: [user('Bonjour'), { id: 'm2', from: 'assistant', text: 'Fait.', files: [], failed: false }] }
const published = { ...base, version: 'v2', panel: { kind: 'published', count: 1, pages: [], error: null, notice: null, publication: { id: 'p1', at: 'x', kind: 'publish', canUndo: true } } }

const makeApi = (overrides = {}) => ({
  state: vi.fn(async () => base),
  settings: vi.fn(async () => ({ enter: 'newline' })),
  saveSettings: vi.fn(async (next) => next),
  sendMessage: vi.fn(async (_b, onEvent) => onEvent({ type: 'state', data: answered })),
  retry: vi.fn(async (onEvent) => onEvent({ type: 'state', data: answered })),
  publish: vi.fn(async (_b, onEvent) => onEvent({ type: 'state', data: published })),
  undo: vi.fn(async () => {}),
  discard: vi.fn(async () => base),
  previewUndo: vi.fn(async () => base),
  cancelUndo: vi.fn(async () => base),
  deleteFile: vi.fn(async () => base),
  deployment: vi.fn(async () => ({ status: 'updating' })),
  ...overrides,
})
const makeAuth = (status = 'signed-in') => ({ status: vi.fn(async () => status), signOut: vi.fn(async () => {}), token: () => 't' })
const cut = () => Object.assign(new Error('cut'), { code: 'cut' })
const code = (c, extra = {}) => Object.assign(new Error(c), { code: c, ...extra })

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }))
afterEach(() => vi.useRealTimers())

const open = async (api = makeApi(), auth = makeAuth()) => {
  const hook = renderHook(() => useEditor({ api, auth }))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  return { ...hook, api, auth }
}
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

test('open=1 is sent when the page opens, never otherwise', async () => {
  const { api, result } = await open()
  expect(api.state).toHaveBeenCalledTimes(1)
  expect(api.state).toHaveBeenCalledWith({ open: true })
  await act(() => result.current.actions.send('Bonjour'))
  expect(api.state).toHaveBeenCalledTimes(1)
})

test('a stream that is cut is followed by GET /api/state every 3 seconds until the answer is there', async () => {
  const api = makeApi({ sendMessage: vi.fn(async () => { throw cut() }) })
  const { result } = await open(api)
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.state.busy).toBeTruthy()
  api.state.mockResolvedValueOnce({ ...base, busy: { kind: 'answer', label: 'Je cherche' } }).mockResolvedValueOnce(answered)
  await tick(3000)
  expect(api.state).toHaveBeenLastCalledWith()
  expect(result.current.state.busy).toBeTruthy()
  await tick(3000)
  expect(result.current.state.messages).toHaveLength(2)
  expect(result.current.state.busy).toBeNull()
  const calls = api.state.mock.calls.length
  await tick(9000)
  expect(api.state.mock.calls.length).toBe(calls)
})

test('the same clientId is used when one message is sent again after a network error', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValueOnce(code('network')) })
  const { result } = await open(api)
  let ok
  await act(async () => { ok = await result.current.actions.send('Bonjour') })
  expect(ok).toBe(false)
  expect(result.current.problem).toMatch(/connexion à Internet/)
  await act(() => result.current.actions.send('Bonjour'))
  const [first, second] = api.sendMessage.mock.calls.map((c) => c[0].clientId)
  expect(first).toBe(second)
  await act(() => result.current.actions.send('Autre'))
  expect(api.sendMessage.mock.calls[2][0].clientId).not.toBe(second)
})

test('UI-12: two quick clicks on Publier make one request', async () => {
  let finish
  const api = makeApi({ publish: vi.fn((_b, onEvent) => new Promise((r) => { finish = () => { onEvent({ type: 'state', data: published }); r() } })) })
  const { result } = await open(api)
  act(() => {
    result.current.actions.publish('v0')
    result.current.actions.publish('v0')
  })
  expect(api.publish).toHaveBeenCalledTimes(1)
  await act(async () => finish())
})

test('UI-17: on 401 the sign-in appears with the notice, and after signing in open=1 brings the conversation back', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValueOnce(code('session')) })
  const { result } = await open(api)
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.session).toBe('signed-out')
  expect(result.current.notice).toBe('Votre session est terminée. Reconnectez-vous pour continuer.')
  api.state.mockResolvedValue(answered)
  await act(async () => result.current.signedIn())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.notice).toBeNull()
  expect(api.state).toHaveBeenCalledTimes(2)
  expect(api.state).toHaveBeenLastCalledWith({ open: true })
  expect(result.current.state.messages).toHaveLength(2)
})

test('a failed send tells the caller and leaves nothing pending', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValueOnce(code('session')) })
  const { result } = await open(api)
  let ok
  await act(async () => { ok = await result.current.actions.send('Bonjour') })
  expect(ok).toBe(false)
  expect(result.current.pending).toBeNull()
})

test('after publishing, GET /api/deployment is asked every 10 seconds until it is updated or failed', async () => {
  const api = makeApi({ state: vi.fn(async () => published) })
  api.deployment.mockResolvedValueOnce({ status: 'updating' }).mockResolvedValueOnce({ status: 'updated' })
  const { result } = await open(api)
  expect(api.deployment).toHaveBeenCalledTimes(1)
  expect(result.current.deployment).toBe('updating')
  await tick(10000)
  expect(result.current.deployment).toBe('updated')
  await tick(30000)
  expect(api.deployment).toHaveBeenCalledTimes(2)
})

test('a publication made long ago shows its real deployment status at once', async () => {
  const api = makeApi({ state: vi.fn(async () => published) })
  api.deployment.mockResolvedValueOnce({ status: 'updated' })
  const { result } = await open(api)
  expect(result.current.deployment).toBe('updated')
  await tick(30000)
  expect(api.deployment).toHaveBeenCalledTimes(1)
})

test('signing out during an upload stops it and shows no session-ended notice', async () => {
  let signal
  const upload = vi.fn(({ signal: s, onStarted }) => {
    signal = s
    onStarted('s1')
    return new Promise((_, reject) => s.addEventListener('abort', () => reject(code('session'))))
  })
  const api = makeApi()
  const hook = await mount(api, upload)
  await act(async () => { hook.result.current.actions.attach([pdf()]) })
  await act(async () => hook.result.current.signOut())
  expect(signal.aborted).toBe(true)
  expect(hook.result.current.session).toBe('signed-out')
  expect(hook.result.current.notice).toBeNull()
  expect(hook.result.current.state.attachments).toHaveLength(0)
})

test('a session error that arrives after a chosen sign-out shows no notice, a later sign-in works normally', async () => {
  const api = makeApi({ sendMessage: vi.fn(() => new Promise((_, reject) => setTimeout(() => reject(code('session')), 100))) })
  const { result } = await open(api)
  let sent
  act(() => { sent = result.current.actions.send('Bonjour') })
  await act(async () => result.current.signOut())
  await tick(200)
  await act(async () => { await sent })
  expect(result.current.notice).toBeNull()
  act(() => result.current.signedIn())
  api.state.mockRejectedValueOnce(code('session'))
  await act(async () => result.current.actions.reload())
  expect(result.current.notice).toMatch(/session est terminée/)
})

test('stale shows the new panel with its notice', async () => {
  const draft = { ...base, panel: { kind: 'draft', count: 1, pages: [], error: null, notice: 'updated', publication: null } }
  const api = makeApi({ publish: vi.fn().mockRejectedValue(code('stale')) })
  const { result } = await open(api)
  api.state.mockResolvedValue(draft)
  await act(() => result.current.actions.publish('v0'))
  expect(result.current.state.panel.notice).toBe('updated')
})

test('busy says the site is being changed in another window', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValue(code('busy')) })
  const { result } = await open(api)
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.problem).toBe('Le site est déjà en cours de modification dans une autre fenêtre. Attendez un instant, puis actualisez la page.')
})

test('a refused upload shows its reason on the file, and removing a file calls the function', async () => {
  const upload = vi.fn().mockRejectedValue(code('refused', { reason: "Ce type de fichier n'est pas accepté." }))
  const api = makeApi()
  const hook = renderHook(() => useEditor({ api, auth: makeAuth(), upload }))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  const f = new File(['x'], 'a.exe')
  await act(async () => hook.result.current.actions.attach([f]))
  const [entry] = hook.result.current.state.attachments
  expect(entry.problem).toEqual({ kind: 'refused', reason: "Ce type de fichier n'est pas accepté." })
  await act(async () => hook.result.current.actions.removeFile(entry.id))
  expect(hook.result.current.state.attachments).toHaveLength(0)
})

test('removing a file that is being sent stops the upload and deletes it', async () => {
  let signal
  const upload = vi.fn(({ signal: s, onProgress, onStarted }) => {
    signal = s
    onStarted('s1')
    onProgress(10)
    return new Promise((_, reject) => s.addEventListener('abort', () => reject(code('aborted'))))
  })
  const api = makeApi()
  const hook = renderHook(() => useEditor({ api, auth: makeAuth(), upload }))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  await act(async () => {
    hook.result.current.actions.attach([new File(['x'], 'a.pdf', { type: 'application/pdf' })])
  })
  const [entry] = hook.result.current.state.attachments
  expect(entry).toMatchObject({ status: 'uploading', percent: 10 })
  await act(async () => hook.result.current.actions.removeFile(entry.id))
  expect(signal.aborted).toBe(true)
  expect(hook.result.current.state.attachments).toHaveLength(0)
  expect(api.deleteFile).toHaveBeenCalledWith('s1')
})

test('a finished upload is replaced by the attachment of the served state', async () => {
  const served = { ...base, attachments: [{ id: 's1', name: 'a.pdf', type: 'PDF', size: 1, status: 'ready' }] }
  const upload = vi.fn(async ({ onProgress }) => { onProgress(100); return served })
  const api = makeApi()
  const auth = makeAuth()
  const hook = renderHook(() => useEditor({ api, auth, upload }))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  await act(async () => hook.result.current.actions.attach([new File(['x'], 'a.pdf')]))
  expect(hook.result.current.state.attachments.map((a) => [a.id, a.status])).toEqual([['s1', 'ready']])
})

const mount = async (api, upload) => {
  const auth = makeAuth()
  const hook = renderHook(() => useEditor({ api, auth, upload }))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  return hook
}
const pdf = () => new File(['x'], 'a.pdf', { type: 'application/pdf' })
const hanging = (log = {}) => vi.fn(({ signal: s, onStarted }) => {
  log.onStarted = onStarted
  return new Promise((_, reject) => s.addEventListener('abort', () => reject(code('aborted'))))
})

test('a file removed before the function answered the start is deleted when the id arrives', async () => {
  const log = {}
  const api = makeApi()
  const hook = await mount(api, hanging(log))
  await act(async () => { hook.result.current.actions.attach([pdf()]) })
  const [entry] = hook.result.current.state.attachments
  await act(async () => hook.result.current.actions.removeFile(entry.id))
  expect(api.deleteFile).not.toHaveBeenCalled()
  await act(async () => log.onStarted('s9'))
  expect(api.deleteFile).toHaveBeenCalledWith('s9')
})

test('the served copy of a file being sent is not shown twice', async () => {
  const log = {}
  const api = makeApi()
  const hook = await mount(api, hanging(log))
  await act(async () => { hook.result.current.actions.attach([pdf()]) })
  await act(async () => log.onStarted('s1'))
  api.state.mockResolvedValue({ ...base, busy: { kind: 'answer', label: '' }, attachments: [{ id: 's1', name: 'a.pdf', type: 'PDF', size: 1, status: 'uploading' }] })
  await act(async () => hook.result.current.actions.discard())
  expect(hook.result.current.state.attachments).toHaveLength(1)
  expect(hook.result.current.state.attachments[0].id).toMatch(/^local-/)
})

test('a file that is uploading on the function without a local upload is shown as stopped', async () => {
  const api = makeApi({ state: vi.fn(async () => ({ ...base, attachments: [{ id: 's1', name: 'a.pdf', type: 'PDF', size: 1, status: 'uploading' }] })) })
  const { result } = await open(api)
  expect(result.current.state.attachments[0].problem).toEqual({ kind: 'stopped' })
})

test('the result of an upload that was removed meanwhile is ignored', async () => {
  let finish
  const upload = vi.fn(({ onStarted }) => { onStarted('s1'); return new Promise((r) => { finish = r }) })
  const api = makeApi()
  const hook = await mount(api, upload)
  await act(async () => { hook.result.current.actions.attach([pdf()]) })
  const [entry] = hook.result.current.state.attachments
  await act(async () => hook.result.current.actions.removeFile(entry.id))
  await act(async () => finish({ ...base, attachments: [{ id: 's1', name: 'a.pdf', type: 'PDF', size: 1, status: 'ready' }] }))
  expect(hook.result.current.state.attachments).toHaveLength(0)
})

test('UI-17: a session that ends during an upload leaves a file that can be resumed after signing in', async () => {
  const resume = { id: 's1' }
  const upload = vi.fn().mockRejectedValueOnce(code('session', { id: 's1', resume })).mockResolvedValue(base)
  const api = makeApi()
  const hook = await mount(api, upload)
  await act(async () => hook.result.current.actions.attach([pdf()]))
  expect(hook.result.current.session).toBe('signed-out')
  const [entry] = hook.result.current.state.attachments
  expect(entry.problem).toEqual({ kind: 'cut' })
  await act(async () => hook.result.current.actions.resumeFile(entry.id))
  expect(upload.mock.calls[1][0].resume).toBe(resume)
})

test('an upload whose photo link expired is stopped: it cannot be resumed, only attached again', async () => {
  const upload = vi.fn().mockRejectedValueOnce(code('expired', { id: 's1' }))
  const hook = await mount(makeApi(), upload)
  await act(async () => hook.result.current.actions.attach([pdf()]))
  expect(hook.result.current.state.attachments[0].problem).toEqual({ kind: 'stopped' })
})

test('a cut stream keeps the message in the conversation until the served state has it, and counts as sent', async () => {
  const api = makeApi({ sendMessage: vi.fn(async () => { throw cut() }) })
  const { result } = await open(api)
  let ok
  await act(async () => { ok = await result.current.actions.send('Bonjour') })
  expect(ok).toBe(true)
  expect(result.current.pending).toBe('Bonjour')
  api.state.mockResolvedValueOnce({ ...base, busy: { kind: 'answer', label: '' } })
  await tick(3000)
  expect(result.current.pending).toBe('Bonjour')
  api.state.mockResolvedValueOnce(answered)
  await tick(3000)
  expect(result.current.pending).toBeNull()
})

test('the same short text sent twice stays pending until the state holds the second one', async () => {
  const said = { ...answered, messages: [user('Oui'), { id: 'm2', from: 'assistant', text: 'Fait.', files: [], failed: false }] }
  const api = makeApi({ state: vi.fn(async () => said), sendMessage: vi.fn(async () => { throw cut() }) })
  const { result } = await open(api)
  await act(async () => { await result.current.actions.send('Oui') })
  api.state.mockResolvedValueOnce({ ...said, busy: { kind: 'answer', label: '' } })
  await tick(3000)
  expect(result.current.pending).toBe('Oui')
  api.state.mockResolvedValueOnce({ ...said, busy: { kind: 'answer', label: '' }, messages: [...said.messages, { ...user('Oui'), id: 'm3' }] })
  await tick(3000)
  expect(result.current.pending).toBeNull()
})

test('a session check that fails shows the sign-in instead of a blank page', async () => {
  const auth = { ...makeAuth(), status: vi.fn(async () => { throw new Error('storage') }) }
  const { result } = await open(makeApi(), auth)
  expect(result.current.session).toBe('signed-out')
})

test('a first load that fails shows a problem, and loading again works', async () => {
  const api = makeApi({ state: vi.fn().mockRejectedValueOnce(code('network')).mockResolvedValue(base) })
  const { result } = await open(api)
  expect(result.current.state).toBeNull()
  expect(result.current.problem).toMatch(/connexion à Internet/)
  await act(async () => result.current.actions.reload())
  expect(result.current.state).not.toBeNull()
  expect(result.current.problem).toBeNull()
})

test('a discard that fails says so in the panel, and tells the caller', async () => {
  const api = makeApi({ discard: vi.fn().mockRejectedValueOnce(code('busy')).mockResolvedValue(base) })
  const { result } = await open(api)
  let ok
  await act(async () => { ok = await result.current.actions.discard() })
  expect(ok).toBe(false)
  expect(result.current.panelProblem).toMatch(/autre fenêtre/)
  expect(result.current.problem).toBeNull()
  await act(async () => { ok = await result.current.actions.discard() })
  expect(ok).toBe(true)
})

test('a publish that never left shows its problem in the panel, not under the chat box', async () => {
  const api = makeApi({ publish: vi.fn().mockRejectedValue(code('network')) })
  const { result } = await open(api)
  await act(() => result.current.actions.publish('v0'))
  expect(result.current.panelProblem).toMatch(/connexion à Internet/)
  expect(result.current.problem).toBeNull()
})

test('previewUndo, cancelUndo and undo failures are panel problems', async () => {
  const api = makeApi({
    previewUndo: vi.fn().mockRejectedValue(code('network')),
    cancelUndo: vi.fn().mockRejectedValue(code('network')),
    undo: vi.fn().mockRejectedValue(code('network')),
  })
  const { result } = await open(api)
  for (const run of [() => result.current.actions.previewUndo(), () => result.current.actions.cancelUndo(), () => result.current.actions.undo('v0')]) {
    await act(async () => { await run() })
    expect(result.current.panelProblem).toMatch(/connexion à Internet/)
    expect(result.current.problem).toBeNull()
  }
})

test('a message refused while a file is still arriving shows the reason under the chat box, and a refused publish in the panel', async () => {
  const waiting = "Un des fichiers joints n'est pas encore arrivé en entier. Attendez la fin de l'envoi."
  const api = makeApi({
    sendMessage: vi.fn().mockRejectedValue(code('refused', { reason: waiting })),
    publish: vi.fn().mockRejectedValue(code('refused', { reason: 'Il n’y a rien à publier.' })),
  })
  const { result } = await open(api)
  let ok
  await act(async () => { ok = await result.current.actions.send('Voici le fichier') })
  expect(ok).toBe(false)
  expect(result.current.problem).toBe(waiting)
  await act(async () => { await result.current.actions.publish('v0') })
  expect(result.current.panelProblem).toBe('Il n’y a rien à publier.')
})

test('a send failure stays with the chat box', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValue(code('network')) })
  const { result } = await open(api)
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.problem).toMatch(/connexion à Internet/)
  expect(result.current.panelProblem).toBeNull()
})

test('working names the work that runs: an answer while it streams, and after a cut stream', async () => {
  let finish
  const api = makeApi({ sendMessage: vi.fn((_b, onEvent) => new Promise((r) => { finish = () => { onEvent({ type: 'state', data: answered }); r() } })) })
  const { result } = await open(api)
  expect(result.current.working).toBeNull()
  act(() => { result.current.actions.send('Bonjour') })
  expect(result.current.working).toBe('answer')
  await act(async () => finish())
  expect(result.current.working).toBeNull()
  api.sendMessage.mockRejectedValueOnce(cut())
  await act(() => result.current.actions.send('Encore'))
  expect(result.current.working).toBe('answer')
})

test('working is publish while a publication runs', async () => {
  let finish
  const api = makeApi({ publish: vi.fn((_b, onEvent) => new Promise((r) => { finish = () => { onEvent({ type: 'state', data: published }); r() } })) })
  const { result } = await open(api)
  act(() => { result.current.actions.publish('v0') })
  expect(result.current.working).toBe('publish')
  await act(async () => finish())
  expect(result.current.working).toBeNull()
})

test('an unknown error on a send says so instead of staying silent', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValue(code('unknown')) })
  const { result } = await open(api)
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.problem).toMatch(/Une erreur est survenue/)
})

test('the problem goes away when a state arrives, and when the session ends or starts again', async () => {
  const api = makeApi({ discard: vi.fn().mockRejectedValueOnce(code('network')).mockResolvedValue(base) })
  const { result } = await open(api)
  await act(async () => result.current.actions.discard())
  expect(result.current.panelProblem).toBeTruthy()
  await act(async () => result.current.actions.discard())
  expect(result.current.panelProblem).toBeNull()
  api.previewUndo.mockRejectedValueOnce(code('network')).mockRejectedValueOnce(code('session'))
  await act(async () => result.current.actions.previewUndo())
  expect(result.current.panelProblem).toBeTruthy()
  await act(async () => result.current.actions.previewUndo())
  expect(result.current.panelProblem).toBeNull()
  api.discard.mockRejectedValueOnce(code('network'))
  await act(async () => { await result.current.actions.discard(); result.current.signedIn() })
  expect(result.current.panelProblem).toBeNull()
  expect(result.current.problem).toBeNull()
})

const failedState = { ...base, version: 'v3', messages: [{ ...user('Bonjour'), failed: true }] }

for (const c of ['model', 'unknown']) {
  test(`an error event (${c}) after the message was stored fetches the state and counts the send as done`, async () => {
    const api = makeApi({ sendMessage: vi.fn().mockRejectedValue(code(c, { streamed: true })) })
    const { result } = await open(api)
    api.state.mockResolvedValue(failedState)
    let ok
    await act(async () => { ok = await result.current.actions.send('Bonjour') })
    expect(ok).toBe(true)
    expect(result.current.pending).toBeNull()
    expect(result.current.state.messages[0].failed).toBe(true)
    await act(() => result.current.actions.send('Bonjour'))
    expect(api.sendMessage.mock.calls[1][0].clientId).not.toBe(api.sendMessage.mock.calls[0][0].clientId)
  })
}

test('a failed answer whose state cannot be fetched leaves nothing pending', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValue(code('model', { streamed: true })) })
  const { result } = await open(api)
  api.state.mockRejectedValueOnce(code('network'))
  await act(() => result.current.actions.send('Bonjour'))
  expect(result.current.pending).toBeNull()
  expect(result.current.problem).toMatch(/connexion à Internet/)
})

test('a state that arrives after a sign-out does not take away the message of the next session', async () => {
  const api = makeApi({ sendMessage: vi.fn().mockRejectedValueOnce(code('model', { streamed: true })).mockReturnValue(new Promise(() => {})) })
  const { result } = await open(api)
  let giveState
  api.state.mockImplementationOnce(() => new Promise((resolve) => { giveState = resolve }))
  await act(async () => { result.current.actions.send('Bonjour') })
  await act(async () => result.current.signOut())
  await act(async () => result.current.signedIn())
  await act(async () => { result.current.actions.send('Encore') })
  await act(async () => giveState(failedState))
  expect(result.current.pending).toBe('Encore')
})

test('a sign-out aborts the open stream and leaves nothing pending', async () => {
  let signal
  const api = makeApi({
    sendMessage: vi.fn((_b, _e, options) => {
      signal = options.signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(code('aborted'))))
    }),
  })
  const { result } = await open(api)
  let sent
  act(() => { sent = result.current.actions.send('Bonjour') })
  await act(async () => result.current.signOut())
  let ok
  await act(async () => { ok = await sent })
  expect(signal.aborted).toBe(true)
  expect(ok).toBe(false)
  expect(result.current.pending).toBeNull()
  expect(result.current.progress).toBeNull()
  expect(result.current.problem).toBeNull()
  act(() => result.current.signedIn())
  act(() => { result.current.actions.send('Encore') })
  expect(api.sendMessage).toHaveBeenCalledTimes(2)
})

const enterSend = { enter: 'send' }
const signInAgain = async (result) => {
  await act(() => result.current.signOut())
  await act(async () => result.current.signedIn())
}

test('the settings are read when the session starts', async () => {
  const { result } = await open(makeApi({ settings: vi.fn(async () => enterSend) }))
  expect(result.current.settings).toEqual(enterSend)
})

test('settings that cannot be read give the default and no problem', async () => {
  const { result } = await open(makeApi({ settings: vi.fn(async () => { throw code('unknown') }) }))
  expect(result.current.settings).toEqual({ enter: 'newline' })
  expect(result.current.problem).toBeNull()
})

test('a saved setting is used and reported with null', async () => {
  const { result, api } = await open()
  let said
  await act(async () => { said = await result.current.actions.saveSettings(enterSend) })
  expect(said).toBeNull()
  expect(api.saveSettings).toHaveBeenCalledWith(enterSend)
  expect(result.current.settings).toEqual(enterSend)
})

test.each([
  ['unknown', 'Votre choix n\'a pas pu être enregistré. Réessayez dans un instant.'],
  ['network', 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.'],
])('a save that fails (%s) keeps the former value and gives the sentence to show', async (kind, sentence) => {
  const { result } = await open(makeApi({ saveSettings: vi.fn(async () => { throw code(kind) }) }))
  let said
  await act(async () => { said = await result.current.actions.saveSettings(enterSend) })
  expect(said).toBe(sentence)
  expect(result.current.settings).toEqual({ enter: 'newline' })
})

test('a session that ended while saving shows the sign-in', async () => {
  const { result } = await open(makeApi({ saveSettings: vi.fn(async () => { throw code('session') }) }))
  await act(() => result.current.actions.saveSettings(enterSend))
  expect(result.current.session).toBe('signed-out')
})

test('a second account never gets the setting of the first, even when its own cannot be read', async () => {
  const settings = vi.fn().mockResolvedValueOnce(enterSend).mockRejectedValue(code('unknown'))
  const { result } = await open(makeApi({ settings }))
  expect(result.current.settings).toEqual(enterSend)
  await signInAgain(result)
  expect(settings).toHaveBeenCalledTimes(2)
  expect(result.current.settings).toEqual({ enter: 'newline' })
})

test('an answer for the first account that arrives after the sign-out is ignored', async () => {
  let answer
  const settings = vi.fn().mockImplementationOnce(() => new Promise((resolve) => { answer = resolve })).mockRejectedValue(code('unknown'))
  const { result } = await open(makeApi({ settings }))
  await signInAgain(result)
  await act(async () => answer(enterSend))
  expect(result.current.settings).toEqual({ enter: 'newline' })
})

test.each([
  ['saved', (finish) => finish.resolve({ enter: 'send' })],
  ['refused', (finish) => finish.reject(code('session'))],
])('a save of the first account that ends (%s) after another signed in changes nothing', async (_name, end) => {
  let finish
  const saveSettings = vi.fn(() => new Promise((resolve, reject) => { finish = { resolve, reject } }))
  const { result } = await open(makeApi({ saveSettings }))
  let saving
  await act(async () => { saving = result.current.actions.saveSettings(enterSend) })
  await signInAgain(result)
  await act(async () => { end(finish); await saving })
  expect(result.current.settings).toEqual({ enter: 'newline' })
  expect(result.current.session).toBe('signed-in')
})

test('a first reading that arrives after a save does not undo it', async () => {
  let answer
  const settings = vi.fn(() => new Promise((resolve) => { answer = resolve }))
  const { result } = await open(makeApi({ settings }))
  await act(() => result.current.actions.saveSettings(enterSend))
  await act(async () => answer({ enter: 'newline' }))
  expect(result.current.settings).toEqual(enterSend)
})

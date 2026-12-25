import { test, expect, vi } from 'vitest'
import { makeApi } from './client.js'

const auth = { token: () => 'tok' }
const enc = new TextEncoder()
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const sse = (chunks) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const chunk of chunks) c.enqueue(typeof chunk === 'string' ? enc.encode(chunk) : chunk)
        c.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
const frame = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
const hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const state = { version: 'v1', messages: [], attachments: [], busy: null, panel: null, limitReached: false }

test('every request has x-session and every POST has the SHA-256 of its exact body', async () => {
  const fetch = vi.fn(async () => json(state))
  const api = makeApi({ auth, fetch })
  await api.state()
  await api.discard()
  const body = { clientId: 'é', text: 'à "x"', fileIds: [] }
  fetch.mockResolvedValueOnce(sse([frame('state', state)]))
  await api.sendMessage(body, () => {})
  for (const [, init] of fetch.mock.calls) expect(init.headers['x-session']).toBe('tok')
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe('/api/state')
  expect(init.headers['x-amz-content-sha256']).toBeUndefined()
  for (const [, post] of fetch.mock.calls.slice(1)) expect(post.method).toBe('POST')
  const sent = fetch.mock.calls[2][1]
  expect(sent.body).toBe(JSON.stringify(body))
  expect(sent.headers['x-amz-content-sha256']).toBe(await hex(sent.body))
  expect(fetch.mock.calls[1][1].headers['x-amz-content-sha256']).toBe(await hex('{}'))
})

test('open=1 is sent only when asked', async () => {
  const fetch = vi.fn(async () => json(state))
  const api = makeApi({ auth, fetch })
  await api.state({ open: true })
  await api.state()
  expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/state?open=1', '/api/state'])
})

test('events cut in the middle of a line or of an accented letter are read correctly', async () => {
  const bytes = enc.encode(frame('progress', { label: 'Je vérifie été' }) + frame('state', state))
  const at = bytes.indexOf(0xc3) + 1
  const fetch = vi.fn(async () => sse([bytes.slice(0, 7), bytes.slice(7, at), bytes.slice(at, at + 20), bytes.slice(at + 20)]))
  const events = []
  await makeApi({ auth, fetch }).sendMessage({ clientId: 'a', text: 'x', fileIds: [] }, (e) => events.push(e))
  expect(events.map((e) => e.type)).toEqual(['progress', 'state'])
  expect(events[0].data.label).toBe('Je vérifie été')
})

test('ping is not passed on, and continue calls the same route again with the same body', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(sse([frame('ping', {}), frame('placing', { name: 'a.pdf', percent: 3 }), frame('continue', {})]))
    .mockResolvedValueOnce(sse([frame('state', state)]))
  const events = []
  await makeApi({ auth, fetch }).publish({ version: 'v1' }, (e) => events.push(e.type))
  expect(events).toEqual(['placing', 'state'])
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[0][0]).toBe('/api/publish')
  expect(fetch.mock.calls[1][1].body).toBe(fetch.mock.calls[0][1].body)
})

test('a stream that stops without an end throws cut; a refused connection throws network', async () => {
  const cut = vi.fn(async () => sse([frame('progress', { label: 'x' })]))
  await expect(makeApi({ auth, fetch: cut }).retry(() => {})).rejects.toMatchObject({ code: 'cut' })
  const down = vi.fn(async () => {
    throw new TypeError('Failed to fetch')
  })
  await expect(makeApi({ auth, fetch: down }).retry(() => {})).rejects.toMatchObject({ code: 'network' })
})

test('an error event and a JSON error both throw their code', async () => {
  const ev = vi.fn(async () => sse([frame('error', { code: 'stale' })]))
  await expect(makeApi({ auth, fetch: ev }).publish({ version: 'v' }, () => {})).rejects.toMatchObject({ code: 'stale' })
  const http = vi.fn(async () => json({ code: 'session' }, 401))
  await expect(makeApi({ auth, fetch: http }).state()).rejects.toMatchObject({ code: 'session' })
  const refused = vi.fn(async () => json({ code: 'refused', reason: 'Non.' }, 422))
  await expect(makeApi({ auth, fetch: refused }).startFile({ name: 'a', size: 1, photoSize: null })).rejects.toMatchObject({ code: 'refused', reason: 'Non.' })
})

test('the routes of the contract', async () => {
  const fetch = vi.fn(async () => json({ links: [], parts: [], status: 'updated', ...state }))
  const api = makeApi({ auth, fetch })
  await api.completeFile('f1')
  await api.deleteFile('f1')
  await api.fileLinks('f1', [1, 2])
  await api.fileLinks('f1', [], { photo: true })
  await api.fileMissing('f1')
  await api.deployment()
  expect(fetch.mock.calls.map(([u, i]) => `${i.method ?? 'GET'} ${u}`)).toEqual([
    'POST /api/files/f1/complete',
    'DELETE /api/files/f1',
    'GET /api/files/f1/links?parts=1,2',
    'GET /api/files/f1/links?parts=&photo=1',
    'GET /api/files/f1/missing',
    'GET /api/deployment',
  ])
})

test('an error event is marked as coming from inside the stream, a refusal before it is not', async () => {
  const ev = vi.fn(async () => sse([frame('error', { code: 'model' })]))
  await expect(makeApi({ auth, fetch: ev }).retry(() => {})).rejects.toMatchObject({ code: 'model', streamed: true })
  const http = vi.fn(async () => json({ code: 'model' }, 500))
  const error = await makeApi({ auth, fetch: http }).retry(() => {}).catch((e) => e)
  expect(error.code).toBe('model')
  expect(error.streamed).toBeUndefined()
})

test('a stream given a signal passes it to fetch and throws aborted when it is aborted', async () => {
  const controller = new AbortController()
  const fetch = vi.fn(async (_u, init) => {
    expect(init.signal).toBe(controller.signal)
    return new Response(
      new ReadableStream({
        start(c) {
          init.signal.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError')))
        },
      }),
    )
  })
  const api = makeApi({ auth, fetch })
  const done = api.sendMessage({ text: 'a' }, () => {}, { signal: controller.signal }).catch((e) => e)
  // The client hashes the body before it calls fetch, which takes an unknown time: aborting before
  // the call would leave this stream with no listener, so it would never end.
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  controller.abort()
  expect((await done).code).toBe('aborted')
  const early = new AbortController()
  early.abort()
  const refused = vi.fn(async () => { throw new DOMException('x', 'AbortError') })
  await expect(makeApi({ auth, fetch: refused }).publish({}, () => {}, { signal: early.signal })).rejects.toMatchObject({ code: 'aborted' })
})

test('the settings are read and saved on their own route', async () => {
  const fetch = vi.fn(async () => json({ enter: 'send' }))
  const api = makeApi({ auth, fetch })
  expect(await api.settings()).toEqual({ enter: 'send' })
  expect(await api.saveSettings({ enter: 'send' })).toEqual({ enter: 'send' })
  expect(fetch.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ['/api/settings', 'GET', undefined],
    ['/api/settings', 'POST', '{"enter":"send"}'],
  ])
})

test('the calls of the page: a publication can be made, and nothing takes it back', () => {
  expect(Object.keys(makeApi({ auth })).sort()).toEqual([
    'completeFile', 'deleteFile', 'deployment', 'discard', 'fileLinks', 'fileMissing', 'publish', 'retry',
    'saveSettings', 'sendMessage', 'settings', 'startFile', 'state',
  ])
})

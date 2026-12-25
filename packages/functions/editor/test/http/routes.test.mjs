import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelError, say } from '../fakes/model.mjs'
import { CLIENT, ISSUER } from '../helpers/tokens.mjs'
import { parseEvents, setupApp } from '../helpers/http.mjs'

const send = (t, body) => t.call('POST', '/api/messages', body)
const text = async (res) => parseEvents(await res.text())

const PATHS = (path) => path.replace(':id', 'f1')

test('S9: every route under /api/ but health needs a valid session', async () => {
  const t = setupApp()
  const now = Math.floor(Date.now() / 1000)
  const bad = [
    undefined,
    'garbage',
    t.issuer.token({ token_use: 'id', aud: CLIENT }),
    t.issuer.token({ client_id: 'other' }),
    t.issuer.token({ iss: `${ISSUER}X` }),
    t.issuer.token({ exp: now - 5, iat: now - 100 }),
    t.issuer.token({ auth_time: now - 13 * 3600 }),
    t.issuer.forged(),
  ]
  const routes = t.app.routes.filter(({ path, method }) => path.startsWith('/api/') && path !== '/api/health' && method !== 'ALL')
  assert.ok(routes.length >= 13, `only ${routes.length} routes found`)
  for (const { method, path } of routes) {
    for (const token of bad) {
      const res = await t.app.request(PATHS(path), {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { 'x-session': token } : {}) },
        ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
      })
      assert.equal(res.status, 401, `${method} ${path}`)
      assert.deepEqual(await res.json(), { code: 'session' })
    }
  }
})

test('health needs no session', async () => {
  const t = setupApp()
  assert.equal((await t.app.request('/api/health')).status, 200)
})

test('GET /api/state gives the state view', async () => {
  const t = setupApp()
  const res = await t.call('GET', '/api/state')
  assert.equal(res.status, 200)
  const view = await res.json()
  assert.deepEqual(view.messages, [])
  assert.equal(view.limitReached, false)
  assert.equal(typeof view.version, 'string')
})

test('GET /api/state?open=1 starts again a conversation left two hours ago, without open it does not', async () => {
  const t = setupApp()
  const old = '2026-12-21T07:00:00Z'
  const seed = () =>
    t.store.update((state) => ({ ...state, messages: [{ id: 'm1', from: 'user', text: 'ancien', files: [], failed: false }] })).then(() =>
      t.bucket.getJson('state.json').then(({ value }) => t.bucket.putJson('state.json', { ...value, updatedAt: old })),
    )
  await seed()
  assert.equal((await (await t.call('GET', '/api/state')).json()).messages.length, 1)
  assert.equal((await (await t.call('GET', '/api/state?open=1')).json()).messages.length, 0)
})

test('a message is answered once on a stream that ends with state', async () => {
  const t = setupApp([say('Bonjour')])
  const res = await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })
  assert.equal(res.status, 200)
  const events = await text(res)
  const last = events.at(-1)
  assert.equal(last.event, 'state')
  assert.deepEqual(last.data.messages.map(({ from, text: body }) => [from, body]), [['user', 'Salut'], ['assistant', 'Bonjour']])
  assert.equal(last.data.busy, null)
  assert.ok(!('clientId' in last.data.messages[0]))
})

test('an empty message without a file gives 422, with only spaces too', async () => {
  const t = setupApp()
  for (const body of ['', '   \n ']) {
    const res = await send(t, { clientId: 'c1', text: body, fileIds: [] })
    assert.equal(res.status, 422)
    assert.equal((await res.json()).code, 'refused')
  }
})

test('an empty text with an attached file is accepted', async () => {
  const t = setupApp([say('Vu')])
  await t.attach()
  const res = await send(t, { clientId: 'c1', text: '', fileIds: ['f1'] })
  const last = (await text(res)).at(-1)
  assert.equal(last.event, 'state')
  assert.equal(last.data.messages[0].files[0].name, 'rapport.pdf')
})

test('a file that is not attached gives 422', async () => {
  const t = setupApp()
  const res = await send(t, { clientId: 'c1', text: 'a', fileIds: ['nope'] })
  assert.equal(res.status, 422)
})

test('more than 20,000 characters gives 413 too-long and nothing is stored', async () => {
  const t = setupApp()
  const res = await send(t, { clientId: 'c1', text: 'a'.repeat(20_001), fileIds: [] })
  assert.equal(res.status, 413)
  assert.deepEqual(await res.json(), { code: 'too-long' })
  assert.equal((await t.store.read()).messages.length, 0)
  assert.equal((await send(t, { clientId: 'c2', text: 'a'.repeat(20_000), fileIds: [] })).status, 200)
})

test('R5: the 101st message of a day gives 429 limit, and the lease is freed', async () => {
  const t = setupApp([say('1'), say('2')], { limit: 2 })
  await (await send(t, { clientId: 'a', text: 'un', fileIds: [] })).text()
  await (await send(t, { clientId: 'b', text: 'deux', fileIds: [] })).text()
  const res = await send(t, { clientId: 'c', text: 'trois', fileIds: [] })
  assert.equal(res.status, 429)
  assert.deepEqual(await res.json(), { code: 'limit' })
  assert.equal((await t.store.read()).busy, null)
  assert.equal((await t.store.read()).messages.length, 4)
})

test('the same clientId twice appears and is answered once', async () => {
  const t = setupApp([say('Bonjour')])
  await (await send(t, { clientId: 'same', text: 'Salut', fileIds: [] })).text()
  const again = await send(t, { clientId: 'same', text: 'Salut', fileIds: [] })
  const events = await text(again)
  assert.deepEqual(events.map(({ event }) => event), ['state'])
  assert.equal(events[0].data.messages.length, 2)
  assert.equal(t.model.calls.length, 1)
  assert.equal((await t.store.read()).messages.length, 2)
})

test('the same clientId sent twice at once is answered once', async () => {
  const t = setupApp([say('Bonjour')])
  const [a, b] = await Promise.all([
    send(t, { clientId: 'same', text: 'Salut', fileIds: [] }),
    send(t, { clientId: 'same', text: 'Salut', fileIds: [] }),
  ])
  await Promise.all([a.text(), b.text()])
  assert.deepEqual([a.status, b.status], [200, 200])
  assert.equal(t.model.calls.length, 1)
  assert.equal((await t.store.read()).messages.filter(({ from }) => from === 'user').length, 1)
})

test('a message sent again while the first is still being stored gets the state, not busy', async () => {
  const t = setupApp([say('Bonjour')])
  await t.store.lease('answer', 'Réflexion…', { clientId: 'same' })
  const res = await send(t, { clientId: 'same', text: 'Salut', fileIds: [] })
  assert.equal(res.status, 200)
  assert.deepEqual((await text(res)).map(({ event }) => event), ['state'])
  assert.equal(t.model.calls.length, 0)
})

test('a file that has not fully arrived cannot be sent, and a file named twice is sent once', async () => {
  const t = setupApp([say('Vu')])
  await t.attach({ status: 'uploading' })
  const res = await send(t, { clientId: 'c1', text: 'voici', fileIds: ['f1'] })
  assert.equal(res.status, 422)
  assert.match((await res.json()).reason, /pas encore arrivé/)
  assert.equal((await t.store.read()).messages.length, 0)
  assert.equal((await t.store.read()).busy, null)
  await t.store.update((state) => ({ ...state, attachments: state.attachments.map((a) => ({ ...a, status: 'ready' })) }))
  await (await send(t, { clientId: 'c2', text: 'voici', fileIds: ['f1', 'f1'] })).text()
  assert.equal((await t.store.read()).messages[0].files.length, 1)
})

test('a lease that cannot be released is logged and the real error is answered', async () => {
  const t = setupApp([], { limit: 0 })
  const lease = t.store.lease
  t.store.lease = async (...args) => ({ ...(await lease(...args)), release: async () => { throw new TypeError('s3 down') } })
  const res = await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })
  assert.equal(res.status, 429)
  assert.ok(t.lines.some((line) => line.event === 'lease' && line.action === 'release' && line.outcome === 'failed' && line.class === 'TypeError'))
})

test('during another answer a message gives 409 busy and is not counted', async () => {
  const t = setupApp([say('x')], { limit: 1 })
  await t.store.lease('answer', 'Réflexion…')
  const res = await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })
  assert.equal(res.status, 409)
  assert.deepEqual(await res.json(), { code: 'busy' })
  assert.equal(await t.usage.reached(), false)
})

test('a model failure ends the stream with error model and marks the message failed', async () => {
  const t = setupApp([])
  const events = await text(await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] }))
  assert.deepEqual(events.at(-1), { event: 'error', data: { code: 'model' } })
  assert.equal((await t.store.read()).messages[0].failed, true)
})

test('a retry answers the failed message again and counts against the limit', async () => {
  const t = setupApp([], { limit: 2 })
  await (await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })).text()
  assert.equal((await t.store.read()).messages[0].failed, true)
  await t.usage.take()
  const res = await t.call('POST', '/api/messages/retry', {})
  assert.equal(res.status, 429)
  const t2 = setupApp([modelError(), say('Enfin')], { limit: 2 })
  await (await send(t2, { clientId: 'c1', text: 'Salut', fileIds: [] })).text()
  const last = (await text(await t2.call('POST', '/api/messages/retry', {}))).at(-1)
  assert.equal(last.event, 'state')
  assert.deepEqual(last.data.messages.map(({ text: body, failed }) => [body, failed]), [['Salut', false], ['Enfin', false]])
  assert.equal(await t2.usage.take(), false)
})

test('a message left without an answer can be retried after a publication', async () => {
  const t = setupApp([modelError(), say('Enfin')])
  await (await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })).text()
  await t.addOperations({ id: 'op1', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 12' }] }, summary: 'Bureau' })
  const { version } = await (await t.call('GET', '/api/state')).json()
  await (await t.call('POST', '/api/publish', { version })).text()
  const res = await t.call('POST', '/api/messages/retry', {})
  assert.equal(res.status, 200)
  const last = (await text(res)).at(-1)
  assert.equal(last.event, 'state')
  assert.equal(last.data.messages.at(-1).text, 'Enfin')
  assert.equal(last.data.publications.length, 1)
})

test('an unexpected failure of the assistant is logged with the class of its cause', async () => {
  const t = setupApp([say('x')])
  t.publisher.workingCopy = async () => { throw new RangeError('private') }
  const events = await text(await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] }))
  assert.deepEqual(events.at(-1), { event: 'error', data: { code: 'unknown' } })
  const line = t.lines.find(({ event }) => event === 'error')
  assert.equal(line.class, 'RangeError')
  assert.doesNotMatch(line.place, /loop\.mjs/)
})

test('a failure to read the state for a message sent again is logged', async () => {
  const t = setupApp([say('Bonjour')])
  await (await send(t, { clientId: 'same', text: 'Salut', fileIds: [] })).text()
  t.publisher.view = async () => { throw new RangeError('github down') }
  const events = await text(await send(t, { clientId: 'same', text: 'Salut', fileIds: [] }))
  assert.deepEqual(events.at(-1), { event: 'error', data: { code: 'unknown' } })
  assert.ok(t.lines.some(({ event, class: kind }) => event === 'error' && kind === 'RangeError'))
})

test('a retry with nothing to retry gives 422', async () => {
  const t = setupApp()
  assert.equal((await t.call('POST', '/api/messages/retry', {})).status, 422)
})

test('a stream pings while the work goes on, and the work finishes when the client goes away', async () => {
  const slow = async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
    return say('Terminé')
  }
  const t = setupApp([slow], { pingMs: 15 })
  const res = await send(t, { clientId: 'c1', text: 'Salut', fileIds: [] })
  const reader = res.body.getReader()
  await reader.read()
  await reader.cancel()
  await new Promise((resolve) => setTimeout(resolve, 200))
  const view = await (await t.call('GET', '/api/state')).json()
  assert.equal(view.busy, null)
  assert.equal(view.messages.at(-1).text, 'Terminé')

  const t2 = setupApp([slow], { pingMs: 15 })
  const events = await text(await send(t2, { clientId: 'c1', text: 'Salut', fileIds: [] }))
  assert.ok(events.filter(({ event }) => event === 'ping').length >= 2)
})

test('publish with the version of the panel streams to state; a wrong version gives the new panel', async () => {
  const t = setupApp()
  await t.addOperations({ id: 'op1', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 12' }] }, summary: 'Bureau' })
  const stale = (await text(await t.call('POST', '/api/publish', { version: 'old' }))).at(-1)
  assert.equal(stale.event, 'state')
  assert.equal(stale.data.panel.notice, 'updated')
  const version = (await (await t.call('GET', '/api/state')).json()).version
  const done = (await text(await t.call('POST', '/api/publish', { version }))).at(-1)
  assert.equal(done.event, 'state')
  assert.equal(done.data.panel.kind, 'published')
})

test('the discard answers with the state view', async () => {
  const t = setupApp()
  const res = await t.call('POST', '/api/discard', {})
  assert.equal(res.status, 200)
  assert.deepEqual((await res.json()).messages, [])
})

test('there is no route to undo', async () => {
  const t = setupApp()
  for (const [method, path] of [['POST', '/api/undo'], ['POST', '/api/undo/preview'], ['DELETE', '/api/undo/preview']]) {
    assert.equal((await t.call(method, path, {})).status, 404, `${method} ${path}`)
  }
})

test('file routes pass through to the uploads', async () => {
  const t = setupApp()
  const started = await (await t.call('POST', '/api/files', { name: 'a.pdf', size: 10, photoSize: null })).json()
  assert.equal(started.id, 'f9')
  assert.deepEqual(await (await t.call('GET', '/api/files/f9/links?parts=1,2')).json(), {
    links: [{ part: 1, url: 'https://x/1' }, { part: 2, url: 'https://x/2' }],
  })
  assert.deepEqual(await (await t.call('GET', '/api/files/f9/missing')).json(), { parts: [3, 4] })
  assert.equal((await t.call('POST', '/api/files/f9/complete', {})).status, 200)
  assert.equal((await t.call('DELETE', '/api/files/f9')).status, 200)
  assert.deepEqual(t.calls.uploads.map(([name]) => name), ['start', 'links', 'missing', 'complete', 'remove'])
  assert.deepEqual(t.calls.uploads[1], ['links', 'f9', [1, 2]])
  t.uploads.photoLink = async (id) => ({ url: `https://x/${id}/photo`, headers: { 'If-None-Match': '*' } })
  assert.deepEqual(await (await t.call('GET', '/api/files/f9/links?parts=1&photo=1')).json(), {
    links: [{ part: 1, url: 'https://x/1' }],
    photo: { url: 'https://x/f9/photo', headers: { 'If-None-Match': '*' } },
  })
})

test('a refused upload gives 422 with its reason', async () => {
  const t = setupApp()
  t.uploads.start = async () => { throw Object.assign(new Error('x'), { code: 'refused', reason: 'Type refusé' }) }
  const res = await t.call('POST', '/api/files', { name: 'a.exe', size: 1, photoSize: null })
  assert.equal(res.status, 422)
  assert.deepEqual(await res.json(), { code: 'refused', reason: 'Type refusé' })
})

test('the deployment status is passed on', async () => {
  const t = setupApp([], { deployment: async () => 'updating' })
  assert.deepEqual(await (await t.call('GET', '/api/deployment')).json(), { status: 'updating' })
})

test('an unexpected error gives unknown and logs its class and place, not its message', async () => {
  const t = setupApp()
  t.uploads.missing = async () => { throw new RangeError('private words of the user') }
  const res = await t.call('GET', '/api/files/f9/missing')
  assert.equal(res.status, 500)
  assert.deepEqual(await res.json(), { code: 'unknown' })
  const line = t.lines.find(({ event }) => event === 'error')
  assert.equal(line.class, 'RangeError')
  assert.match(line.place, /GET \/api\/files\/:id\/missing/)
  assert.ok(!JSON.stringify(t.lines).includes('private words'))
})

test('/events runs the sweep for the scheduled job and does nothing for another body', async () => {
  let swept = 0
  const t = setupApp([], { sweep: async () => { swept += 1; return { removed: 0 } } })
  const post = (body) => t.app.request('/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  assert.equal((await post(JSON.stringify({ job: 'sweep' }))).status, 200)
  assert.equal(swept, 1)
  for (const body of [JSON.stringify({ job: 'other' }), '{}', 'not json', '']) {
    assert.equal((await post(body)).status, 200)
  }
  assert.equal(swept, 1)
})

test('a file sent with a message leaves the attached list and cannot be deleted', async () => {
  const t = setupApp([say('Vu')])
  await t.attach()
  assert.equal((await (await t.call('GET', '/api/state')).json()).attachments.length, 1)
  await (await send(t, { clientId: 'c1', text: 'voici', fileIds: ['f1'] })).text()
  const view = await (await t.call('GET', '/api/state')).json()
  assert.deepEqual(view.attachments, [])
  assert.equal(view.messages[0].files[0].id, 'f1')
  const res = await t.call('DELETE', '/api/files/f1')
  assert.equal(res.status, 422)
  assert.equal((await res.json()).code, 'refused')
  assert.equal((await t.store.read()).attachments.length, 1)
})

const settingsOf = (t, sub) => {
  const extra = { 'x-session': t.issuer.token({ sub }) }
  return {
    get: async () => (await t.call('GET', '/api/settings', undefined, extra)).json(),
    post: (body) => t.call('POST', '/api/settings', body, extra),
  }
}

test('each account has its own setting of the Enter key', async () => {
  const t = setupApp()
  const one = settingsOf(t, 'user1')
  const two = settingsOf(t, 'user2')
  assert.deepEqual(await one.get(), { enter: 'newline' })
  const res = await one.post({ enter: 'send' })
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { enter: 'send' })
  assert.deepEqual(await one.get(), { enter: 'send' })
  assert.deepEqual(await two.get(), { enter: 'newline' })
})

test('the account of a setting comes from the session, never from the body', async () => {
  const t = setupApp()
  await settingsOf(t, 'user1').post({ enter: 'send', account: 'user2', sub: 'user2' })
  assert.deepEqual(await settingsOf(t, 'user1').get(), { enter: 'send' })
  assert.deepEqual(await settingsOf(t, 'user2').get(), { enter: 'newline' })
  assert.deepEqual([...t.bucket.objects.keys()].filter((key) => key.startsWith('settings/')), ['settings/user1.json'])
})

test('an unknown setting is refused and nothing is stored', async () => {
  const t = setupApp()
  for (const body of [{ enter: 'x' }, { enter: null }, { enter: ['send'] }, {}]) {
    const res = await settingsOf(t, 'user1').post(body)
    assert.equal(res.status, 422, JSON.stringify(body))
    assert.deepEqual(await res.json(), { code: 'refused', reason: "Ce réglage n'existe pas." })
  }
  assert.equal(t.bucket.objects.has('settings/user1.json'), false)
})

test('the settings need a session', async () => {
  const t = setupApp()
  for (const method of ['GET', 'POST']) {
    const res = await t.app.request('/api/settings', { method, headers: { 'content-type': 'application/json' } })
    assert.equal(res.status, 401, method)
    assert.deepEqual(await res.json(), { code: 'session' })
  }
})

test('settings that cannot be read do not keep the state from being served', async () => {
  const t = setupApp()
  const getJson = t.bucket.getJson
  t.bucket.getJson = async (key) => {
    if (key.startsWith('settings/')) throw new RangeError('s3 down')
    return getJson(key)
  }
  const res = await t.call('GET', '/api/settings')
  assert.equal(res.status, 500)
  assert.deepEqual(await res.json(), { code: 'unknown' })
  assert.equal((await t.call('GET', '/api/state')).status, 200)
})

test('starting the conversation again keeps the setting', async () => {
  const t = setupApp()
  await settingsOf(t, 'user1').post({ enter: 'send' })
  assert.equal((await t.call('POST', '/api/discard', {})).status, 200)
  assert.deepEqual(await settingsOf(t, 'user1').get(), { enter: 'send' })
})

test("UI-2: a file keeps the name of the user's computer, before and after sending", async () => {
  const t = setupApp([say('Reçu.')])
  await t.store.update((state) => ({
    ...state,
    attachments: [{ id: 'f1', given: 'paper.pdf', name: 'paper-2.pdf', type: 'PDF', size: 10, photoSize: null, uploadId: 'u', status: 'ready' }],
  }))
  assert.equal((await (await t.call('GET', '/api/state')).json()).attachments[0].name, 'paper.pdf')

  const res = await t.call('POST', '/api/messages', { clientId: 'c-given', text: 'Voici', fileIds: ['f1'] })
  const last = parseEvents(await res.text()).at(-1)
  assert.equal(last.data.messages[0].files[0].name, 'paper.pdf')
  // The free name is still what the file would be called on the site.
  assert.equal((await t.store.read()).attachments[0].name, 'paper-2.pdf')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeStateStore, LEASE_MS, RENEW_MS } from '../../lib/store/state.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'

const HOUR = 3600_000
const clock = (start = '2026-12-21T10:00:00Z') => {
  let t = new Date(start).getTime()
  return { now: () => new Date(t), advance: (ms) => { t += ms } }
}
const setup = (start) => {
  const c = clock(start)
  const bucket = makeFakeBucket({ now: c.now })
  return { c, bucket, store: makeStateStore({ bucket, now: c.now }) }
}
const addMessage = (text) => (state) => ({
  ...state,
  messages: [...state.messages, { id: `m${state.messages.length}`, from: 'user', text, files: [], failed: false }],
  updatedAt: undefined,
})

test('read returns an empty state when nothing is stored, without writing', async () => {
  const { store, bucket } = setup()
  const state = await store.read()
  assert.deepEqual(
    { ...state, updatedAt: undefined },
    {
      messages: [], modelMessages: [], attachments: [], operations: [],
      busy: null, placed: [], publishing: null, publications: [], showPublished: false, updatedAt: undefined,
    },
  )
  assert.equal(bucket.objects.size, 0)
})

test('two updates at the same time are both kept', async () => {
  const { store } = setup()
  await Promise.all([store.update(addMessage('a')), store.update(addMessage('b'))])
  const texts = (await store.read()).messages.map((m) => m.text).sort()
  assert.deepEqual(texts, ['a', 'b'])
})

test('update fails with busy after 5 refused writes', async () => {
  const { store, bucket } = setup()
  await store.update(addMessage('a'))
  const real = bucket.putJson
  let attempts = 0
  bucket.putJson = async (key, value, options) => {
    attempts += 1
    // Someone else always writes first.
    await real(key, value)
    return real(key, value, options)
  }
  await assert.rejects(store.update(addMessage('b')), { code: 'busy' })
  assert.equal(attempts, 5)
})

test('R1: a second store on the same bucket sees the same conversation', async () => {
  const { store, bucket, c } = setup()
  await store.update(addMessage('hello'))
  const other = makeStateStore({ bucket, now: c.now })
  assert.equal((await other.read()).messages[0].text, 'hello')
})

test('update stamps updatedAt', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  assert.equal((await store.read()).updatedAt, c.now().toISOString())
})

test('R2: starts again 2 h 01 after the last message, not at 1 h 59', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  c.advance(2 * HOUR - 60_000)
  assert.equal((await store.openIfStale()).messages.length, 1)
  c.advance(2 * 60_000)
  assert.equal((await store.openIfStale()).messages.length, 0)
  assert.equal((await store.read()).messages.length, 0)
})

test('R2: read alone never starts again', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  c.advance(10 * 24 * HOUR)
  assert.equal((await store.read()).messages.length, 1)
})

const keepsWork = {
  'an operation': (s) => ({ ...s, operations: [{ id: 'o1' }] }),
  'an attached file': (s) => ({ ...s, attachments: [{ id: 'f1' }] }),
  'a failed publication': (s) => ({ ...s, publishing: { id: 'p1', version: 'v', kind: 'publish' } }),
}
for (const [name, change] of Object.entries(keepsWork)) {
  test(`R2: ${name} keeps the conversation, even after 10 days`, async () => {
    const { store, c } = setup()
    await store.update(addMessage('a'))
    await store.update(change)
    c.advance(10 * 24 * HOUR)
    assert.equal((await store.openIfStale()).messages.length, 1)
  })
}

test('R2: a valid lease keeps the conversation', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  c.advance(2 * HOUR + 1000)
  // Lease taken just before opening.
  const raw = await store.read()
  assert.equal(raw.busy, null)
  await store.lease('answer', 'x')
  assert.equal((await store.openIfStale()).messages.length, 1)
})

test('a second lease is refused while one is valid', async () => {
  const { store, c } = setup()
  await store.lease('answer', 'Je réfléchis')
  await assert.rejects(store.lease('publish', 'Publication'), { code: 'busy' })
  c.advance(LEASE_MS + 1)
  await store.lease('publish', 'Publication')
})

test('a lease lasts 60 seconds and renew extends it', async () => {
  const { store, c } = setup()
  assert.equal(LEASE_MS, 60_000)
  assert.equal(RENEW_MS, 20_000)
  const lease = await store.lease('answer', 'x')
  c.advance(50_000)
  await lease.renew()
  c.advance(50_000)
  await assert.rejects(store.lease('answer', 'y'), { code: 'busy' })
  assert.equal((await store.read()).busy.kind, 'answer')
})

test('release frees the lease', async () => {
  const { store } = setup()
  const lease = await store.lease('answer', 'x')
  await lease.release()
  assert.equal((await store.read()).busy, null)
  await store.lease('answer', 'y')
})

test('the lease is renewed on its own while the work goes on', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { store, c } = setup()
  const lease = await store.lease('answer', 'x')
  const first = (await store.read()).busy.until
  c.advance(RENEW_MS)
  t.mock.timers.tick(RENEW_MS)
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok((await store.read()).busy.until > first)
  await lease.release()
})

test('a lease another request took over is lost, and renewing it writes nothing', async () => {
  const { store, bucket, c } = setup()
  const lease = await store.lease('answer', 'x')
  c.advance(LEASE_MS + 1)
  await store.lease('publish', 'y')
  const etag = bucket.objects.get('state.json').etag
  await lease.renew()
  assert.equal(lease.lost(), true)
  assert.equal(bucket.objects.get('state.json').etag, etag)
  await lease.release()
  assert.equal((await store.read()).busy.kind, 'publish')
})

const ticks = async (count) => {
  for (let i = 0; i < count; i += 1) await new Promise((resolve) => setImmediate(resolve))
}

test('a renewal that fails or finds the lease lost is logged', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const c = clock()
  const bucket = makeFakeBucket({ now: c.now })
  const logged = []
  const store = makeStateStore({ bucket, now: c.now, log: (entry) => logged.push(entry) })
  const lease = await store.lease('answer', 'x')
  const put = bucket.putJson
  bucket.putJson = async () => { throw new TypeError('network') }
  t.mock.timers.tick(RENEW_MS)
  await ticks(10)
  bucket.putJson = put
  assert.deepEqual(logged, [{ event: 'lease', action: 'renew', outcome: 'failed', class: 'TypeError' }])
  c.advance(LEASE_MS + 1)
  await store.lease('publish', 'y')
  t.mock.timers.tick(RENEW_MS)
  await ticks(10)
  assert.deepEqual(logged.at(-1), { event: 'lease', action: 'renew', outcome: 'lost' })
  assert.equal(lease.lost(), true)
})

test('after the lease ran out, an unanswered message is marked failed', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  await store.lease('answer', 'x')
  c.advance(LEASE_MS + 1)
  const state = await store.read()
  assert.equal(state.messages[0].failed, true)
  assert.equal(state.busy, null)
})

test('an answered message is not marked failed', async () => {
  const { store, c } = setup()
  await store.update(addMessage('a'))
  await store.update((s) => ({ ...s, messages: [...s.messages, { id: 'a1', from: 'assistant', text: 'ok', files: [], failed: false }] }))
  await store.lease('answer', 'x')
  c.advance(LEASE_MS + 1)
  assert.equal((await store.read()).messages[0].failed, false)
})

test('reset empties the state', async () => {
  const { store } = setup()
  await store.update(addMessage('a'))
  await store.update(keepsWork['an operation'])
  await store.reset()
  const state = await store.read()
  assert.deepEqual([state.messages, state.operations], [[], []])
})

test('R2: a write landing between the staleness check and the reset is kept', async () => {
  const { store: seedStore, bucket, c } = setup()
  await seedStore.update(addMessage('a'))
  c.advance(3 * HOUR)
  let first = true
  const racing = {
    ...bucket,
    getJson: async (key) => {
      const found = await bucket.getJson(key)
      if (first) {
        first = false
        await seedStore.update(addMessage('b'))
      }
      return found
    },
  }
  const store = makeStateStore({ bucket: racing, now: c.now })
  assert.equal((await store.openIfStale()).messages.length, 2)
  assert.equal((await seedStore.read()).messages.length, 2)
})

test('an unfinished publication or an undo to confirm of the earlier version is dropped', async () => {
  const { store, bucket, c } = setup()
  bucket.seed('state.json', {
    messages: [], modelMessages: [], attachments: [], operations: [], busy: null, publications: [],
    placed: [{ fileId: 'f1', variant: 'original', name: 'rapport.pdf', etag: 'e' }],
    undoPreview: true, publishFailed: true, showPublished: false,
    publishing: { id: 'p1', kind: 'undo', place: [], takeOff: [] },
    updatedAt: c.now().toISOString(),
  })
  const state = await store.read()
  assert.equal(state.publishing, null)
  assert.equal(state.publishFailed, false)
  // Its pages may be online: a file still listed here would be taken off the site.
  assert.deepEqual(state.placed, [])
  assert.equal('undoPreview' in state, false)
})

test('an unfinished publication of this version is kept', async () => {
  const { store } = setup()
  await store.update((state) => ({ ...state, publishing: { id: 'p1', place: [] }, publishFailed: true }))
  const state = await store.read()
  assert.deepEqual(state.publishing, { id: 'p1', place: [] })
  assert.equal(state.publishFailed, true)
})

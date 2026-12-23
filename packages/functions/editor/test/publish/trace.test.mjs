import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replace, setup } from '../helpers/publisher.mjs'

const message = (id, from) => ({ id, from, text: `Message ${id}`, files: [], failed: false })

const say = (t, ...messages) => t.store.update((state) => ({ ...state, messages: [...state.messages, ...messages] }))

const conversation = async () => {
  const t = setup()
  await say(t, message('m1', 'user'), message('m2', 'assistant'))
  await t.addOperations(replace('a', 'Bureau 12'))
  return t
}

const undoNow = async (t) => {
  const { version } = await t.publisher.previewUndo()
  assert.equal((await t.publisher.undo({ version, onEvent: t.onEvent })).result, 'done')
}

// The function dies after the commit, before anything about it is recorded.
const interrupt = async (t) => {
  const { version } = await t.publisher.currentDraft()
  const put = t.bucket.putJson
  let crash = true
  t.bucket.putJson = async (key, ...rest) => {
    if (crash && key.startsWith('publications/')) {
      crash = false
      throw new Error('the function died')
    }
    return put(key, ...rest)
  }
  await assert.rejects(t.publisher.publish({ version }), /died/)
}

test('a publication leaves one entry, after the message it follows', async () => {
  const t = await conversation()
  await t.publishNow()
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications, [
    { id: panel.publication.id, kind: 'publish', count: 1, pageCount: 1, at: '2026-12-21T10:00:00.000Z', after: 'm2' },
  ])
  assert.equal(panel.pageCount, 1)
})

test('publish, undo, undo again: three entries of kinds publish, undo, restore', async () => {
  const t = await conversation()
  await t.publishNow()
  await undoNow(t)
  await undoNow(t)
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications.map(({ kind }) => kind), ['publish', 'undo', 'restore'])
  assert.equal(panel.publication.kind, 'restore')
})

test('undoing a restored publication is an undo', async () => {
  const t = await conversation()
  await t.publishNow()
  await undoNow(t)
  await undoNow(t)
  assert.equal((await t.publisher.previewUndo()).panel.kind, 'undo')
  await undoNow(t)
  assert.deepEqual((await t.publisher.view()).publications.map(({ kind }) => kind), ['publish', 'undo', 'restore', 'undo'])
})

test('an interrupted publication finished later leaves one entry, at the message it followed when it was asked', async () => {
  const t = await conversation()
  await interrupt(t)
  await say(t, message('m3', 'user'))
  await t.publisher.view()
  const { publications } = await t.publisher.view()
  assert.deepEqual(publications.map(({ after }) => after), ['m2'])
})

test('finishing again after the entry was written adds no second one', async () => {
  const t = await conversation()
  await t.publishNow()
  await undoNow(t)
  // The same publication is found again, as when the answer to the last write was lost.
  const [, entry] = (await t.store.read()).publications
  await t.store.update((state) => ({
    ...state,
    publishing: { id: entry.id, kind: 'undo', files: [], place: [], takeOff: [], count: 1, after: 'm2' },
  }))
  t.repository.findPublication = async () => ({ sha: 'sha' })
  assert.equal((await t.publisher.view()).publications.length, 2)
})

test('a publication asked before the trace existed is traced at the last message', async () => {
  const t = await conversation()
  await interrupt(t)
  await t.store.update((state) => {
    const publishing = { ...state.publishing }
    delete publishing.after
    delete publishing.pageCount
    return { ...state, publishing }
  })
  const { publications } = await t.publisher.view()
  assert.deepEqual(publications.map(({ after, pageCount }) => [after, pageCount]), [['m2', null]])
})

test('without any message the entry has after null', async () => {
  const t = setup()
  await t.addOperations(replace('a', 'Bureau 12'))
  await t.publishNow()
  assert.deepEqual((await t.publisher.view()).publications.map(({ after }) => after), [null])
})

test('a stored conversation without the list opens, and gets it with its next publication', async () => {
  const t = await conversation()
  await t.store.update((state) => {
    const old = { ...state }
    delete old.publications
    return old
  })
  assert.deepEqual((await t.publisher.view()).publications, [])
  await t.publishNow()
  assert.equal((await t.publisher.view()).publications.length, 1)
})

test('a record without a number of pages gives pageCount null', async () => {
  const t = await conversation()
  await t.publishNow()
  const { value } = await t.bucket.getJson('publication.json')
  delete value.pageCount
  await t.bucket.putJson('publication.json', value)
  assert.equal((await t.publisher.view()).panel.pageCount, null)
})

test('a draft and an undo to confirm give their number of pages', async () => {
  const t = await conversation()
  assert.equal((await t.publisher.view()).panel.pageCount, 1)
  await t.publishNow()
  assert.equal((await t.publisher.previewUndo()).panel.pageCount, 1)
})

test('starting the conversation again empties the list', async () => {
  const t = await conversation()
  await t.publishNow()
  await t.publisher.discard()
  assert.deepEqual((await t.publisher.view()).publications, [])
})

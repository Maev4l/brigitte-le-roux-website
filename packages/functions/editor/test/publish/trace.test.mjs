import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crashAfterCommit, replace, setup } from '../helpers/publisher.mjs'

const AT = '2026-12-21T10:00:00.000Z'

const message = (id, from) => ({ id, from, text: `Message ${id}`, files: [], failed: false })

const say = (t, ...messages) => t.store.update((state) => ({ ...state, messages: [...state.messages, ...messages] }))

const conversation = async () => {
  const t = setup()
  await say(t, message('m1', 'user'), message('m2', 'assistant'))
  await t.addOperations(replace('a', 'Bureau 12'))
  return t
}

// The function dies after the commit, before anything about it is recorded.
const interrupt = async (t) => {
  const { version } = await t.publisher.currentDraft()
  crashAfterCommit(t)
  await assert.rejects(t.publisher.publish({ version }), /died/)
}

test('a publication leaves one entry, after the message it follows', async () => {
  const t = await conversation()
  await t.publishNow()
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications, [{ id: panel.publication.id, count: 1, pageCount: 1, at: AT, after: 'm2' }])
  assert.equal(panel.pageCount, 1)
  assert.deepEqual(panel.publication, { id: publications[0].id, at: AT })
  assert.equal((await t.publisher.lastPublication()).sha, t.octokit.commits.at(-1).sha)
})

test('publishing writes no publication record', async () => {
  const t = await conversation()
  await t.publishNow()
  assert.deepEqual([...t.bucket.objects.keys()].filter((key) => key.startsWith('publication')), [])
})

test('a conversation stored earlier opens with its traces', async () => {
  const t = setup()
  const entry = { id: 'p0', kind: 'publish', count: 1, pageCount: 1, at: AT, after: 'm2' }
  await say(t, message('m1', 'user'), message('m2', 'assistant'))
  await t.store.update((state) => ({ ...state, publications: [entry], showPublished: true }))
  const { publications, panel } = await t.publisher.view()
  assert.deepEqual(publications, [{ id: 'p0', count: 1, pageCount: 1, at: AT, after: 'm2' }])
  assert.equal(panel.kind, 'published')
  assert.deepEqual(panel.publication, { id: 'p0', at: AT })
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
  // The same publication is found again, as when the answer to the last write was lost.
  const [entry] = (await t.store.read()).publications
  await t.store.update((state) => ({
    ...state,
    publishing: { id: entry.id, files: [], place: [], count: 1, pageCount: 1, after: 'm2' },
  }))
  t.repository.findPublication = async () => ({ sha: 'sha' })
  assert.equal((await t.publisher.view()).publications.length, 1)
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

test('an entry without a number of pages gives pageCount null', async () => {
  const t = setup()
  await t.store.update((state) => ({ ...state, publications: [{ id: 'p0', count: 1, at: AT, after: null }], showPublished: true }))
  const { publications, panel } = await t.publisher.view()
  assert.equal(panel.pageCount, null)
  assert.equal(publications[0].pageCount, null)
})

test('a draft gives its number of pages', async () => {
  const t = await conversation()
  assert.equal((await t.publisher.view()).panel.pageCount, 1)
})

test('starting the conversation again empties the list', async () => {
  const t = await conversation()
  await t.publishNow()
  await t.publisher.discard()
  assert.deepEqual((await t.publisher.view()).publications, [])
})

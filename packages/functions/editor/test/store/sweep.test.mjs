import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sweep } from '../../lib/store/sweep.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'

const DAY = 86400_000
const NOW = new Date('2026-12-21T10:00:00Z')
const ago = (days) => new Date(NOW.getTime() - days * DAY)
const setup = () => ({ bucket: makeFakeBucket({ now: () => NOW }), now: () => NOW })

const seedState = (bucket, days, extra = {}) =>
  bucket.seed('state.json', { messages: [], attachments: [{ id: 'f1' }], operations: [], updatedAt: ago(days).toISOString(), ...extra })

test('R3: at 90 days the state and its files are deleted', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 90)
  bucket.seed('files/f1/original', {}, ago(90))
  const { removed } = await sweep({ bucket, now })
  assert.equal(removed, 2)
  assert.deepEqual([...bucket.objects.keys()], [])
})

test('R3: at 89 days nothing is deleted', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 89)
  bucket.seed('files/f1/original', {}, ago(89))
  assert.equal((await sweep({ bucket, now })).removed, 0)
  assert.equal(bucket.objects.size, 2)
})

test('files of a live state are kept', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 1)
  bucket.seed('files/f1/original', {}, ago(200))
  assert.equal((await sweep({ bucket, now })).removed, 0)
})

test('a file id that only appears in the text of a message does not keep the file', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 1, {
    attachments: [],
    messages: [{ id: 'm1', from: 'user', text: 'f9', files: [{ id: 'f8' }] }],
    operations: [{ action: 'set_photo', args: { fileId: 'f7' } }],
    placed: [{ fileId: 'f6' }],
  })
  for (const id of ['f6', 'f7', 'f8', 'f9']) bucket.seed(`files/${id}/original`, {}, ago(200))
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()].filter((key) => key.startsWith('files/')).sort(), ['files/f6/original', 'files/f7/original', 'files/f8/original'])
})

test('the settings of an account are kept, however old', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 90)
  bucket.seed('settings/user1.json', { enter: 'send' }, ago(90))
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()], ['settings/user1.json'])
})

test('what the earlier version kept for undo is deleted', async () => {
  const { bucket, now } = setup()
  bucket.seed('publication.json', { id: 'p1', at: ago(1).toISOString() })
  bucket.seed('publications/p1.json', { id: 'p1', at: ago(1).toISOString(), files: ['f2'], added: [{ fileId: 'f2' }] })
  bucket.seed('files/f2/original', {}, ago(91))
  const { removed } = await sweep({ bucket, now })
  assert.equal(removed, 3)
  assert.deepEqual([...bucket.objects.keys()], [])
})

test('the archive is never cleaned, and an unfinished publication keeps its files', async () => {
  const { bucket, now } = setup()
  const archived = 'archives/2026-01-01T00-00-00-000Z/a.pdf'
  seedState(bucket, 1, { attachments: [], publishing: { id: 'p1', place: [], replace: [{ fileId: 'f1' }] } })
  bucket.seed('files/f1/original', {}, ago(200))
  bucket.seed(archived, {}, ago(400))
  assert.equal((await sweep({ bucket, now })).removed, 0)
  assert.ok(bucket.objects.has(archived))
  assert.ok(bucket.objects.has('files/f1/original'))
})

const unfinishedState = (bucket, extra = {}) => {
  seedState(bucket, 200, {
    messages: [{ id: 'm1', from: 'user', text: 'old', files: [{ id: 'f8' }] }],
    publications: [{ id: 'p0' }],
    publishing: {
      id: 'p1', online: { sha: 's', at: ago(200).toISOString() }, place: [],
      replace: [{ name: 'a.pdf', fileId: 'f2' }], remove: [{ name: 'b.pdf' }], swapped: [], cleared: [],
    },
    ...extra,
  })
  for (const id of ['f1', 'f2', 'f8']) bucket.seed(`files/${id}/original`, {}, ago(200))
}

test('an unfinished publication outlives the conversation: its record and its files are kept', async () => {
  const { bucket, now } = setup()
  unfinishedState(bucket)
  const before = (await bucket.getJson('state.json')).value
  for (let day = 0; day < 2; day += 1) await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()].sort(), ['files/f2/original', 'state.json'])
  const { value } = await bucket.getJson('state.json')
  assert.deepEqual(value.publishing, before.publishing)
  assert.equal(value.updatedAt, before.updatedAt)
  assert.deepEqual([value.messages, value.attachments, value.publications], [[], [], []])
})

test('an old publication that is online with no file left is cleaned like the rest', async () => {
  const { bucket, now } = setup()
  unfinishedState(bucket)
  const { value } = await bucket.getJson('state.json')
  bucket.seed('state.json', { ...value, publishing: { ...value.publishing, cleared: ['a.pdf', 'b.pdf'] } })
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()], [])
})

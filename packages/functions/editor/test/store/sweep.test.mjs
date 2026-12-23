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

test('files named by a publication younger than 90 days are kept', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 100, { attachments: [] })
  bucket.seed('publications/p1.json', { id: 'p1', at: ago(10).toISOString(), files: ['f2'] })
  bucket.seed('files/f2/original', {}, ago(100))
  bucket.seed('files/f3/original', {}, ago(100))
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()].sort(), ['files/f2/original', 'publications/p1.json'])
})

test('older publication records and their files are deleted, publication.json is kept', async () => {
  const { bucket, now } = setup()
  bucket.seed('publications/p0.json', { id: 'p0', at: ago(91).toISOString(), files: ['f4'] })
  bucket.seed('files/f4/photo.jpg', {}, ago(95))
  bucket.seed('publication.json', { id: 'p0' })
  const { removed } = await sweep({ bucket, now })
  assert.equal(removed, 2)
  assert.deepEqual([...bucket.objects.keys()], ['publication.json'])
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

test('files added or removed by a publication record are kept while it is younger than 90 days', async () => {
  const { bucket, now } = setup()
  bucket.seed('publications/p2.json', {
    id: 'p2',
    at: ago(5).toISOString(),
    files: [{ path: 'packages/website/content/pages/home.fr.md', before: 'a', after: 'b' }],
    added: [{ fileId: 'f5', variant: 'original' }],
    removed: [{ fileId: 'f6', variant: 'photo.jpg' }],
  })
  bucket.seed('files/f5/original', {}, ago(100))
  bucket.seed('files/f6/photo.jpg', {}, ago(100))
  bucket.seed('files/f7/original', {}, ago(100))
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()].sort(), ['files/f5/original', 'files/f6/photo.jpg', 'publications/p2.json'])
})

test('the settings of an account are kept, however old', async () => {
  const { bucket, now } = setup()
  seedState(bucket, 90)
  bucket.seed('settings/user1.json', { enter: 'send' }, ago(90))
  await sweep({ bucket, now })
  assert.deepEqual([...bucket.objects.keys()], ['settings/user1.json'])
})

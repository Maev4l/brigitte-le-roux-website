import { test } from 'node:test'
import assert from 'node:assert/strict'
import { S3Client } from '@aws-sdk/client-s3'
import { makeUploads } from '../../lib/files/uploads.mjs'
import { planParts, MiB } from '../../lib/files/parts.mjs'
import { makeStateStore } from '../../lib/store/state.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'
import { makeFakeS3 } from '../fakes/s3-client.mjs'
import { makeFakeSiteFiles } from '../fakes/site-files.mjs'

const setup = ({ siteFiles = [], pageSize } = {}) => {
  const s3 = makeFakeS3({ pageSize })
  // A real client signs the links; its network calls go to the fake.
  const client = new S3Client({ region: 'eu-central-1', credentials: { accessKeyId: 'AKIA', secretAccessKey: 'secret' } })
  client.send = s3.send
  const records = makeFakeBucket()
  const store = makeStateStore({ bucket: records, now: () => new Date('2026-01-01T10:00:00Z') })
  const site = makeFakeSiteFiles(siteFiles)
  const uploads = makeUploads({ client, bucket: 'private', store, siteFiles: site })
  return { s3, store, records, uploads }
}

const PDF = Buffer.from('%PDF-1.7 content')

test('part size is 16 MiB, or more so that there are at most 9000 parts', () => {
  const plan = (size) => planParts(size, 16 * MiB)
  assert.deepEqual(plan(10_000_000), { partSize: 16 * MiB, parts: 1 })
  assert.deepEqual(plan(146_000_000), { partSize: 16 * MiB, parts: 9 })
  assert.deepEqual(plan(6 * 1024 ** 3), { partSize: 16 * MiB, parts: 384 })
  const huge = plan(5 * 1024 ** 4)
  assert.ok(huge.parts <= 9000 && huge.partSize > 16 * MiB)
  assert.ok(huge.partSize * huge.parts >= 5 * 1024 ** 4)
})

test('start cleans the name, keeps it free and answers the plan', async () => {
  const { uploads, store } = setup({ siteFiles: [{ name: 'Ete-a-Paris.pdf', size: 1 }] })
  const first = await uploads.start({ name: 'Été à Paris.pdf', size: 146_000_000, photoSize: null })
  assert.equal(first.name, 'Ete-a-Paris-2.pdf')
  assert.equal(first.partSize, 16 * MiB)
  assert.equal(first.parts, 9)
  assert.equal(first.photo, null)
  const second = await uploads.start({ name: 'ETE-A-PARIS.pdf', size: 10, photoSize: null })
  assert.equal(second.name, 'ETE-A-PARIS-3.pdf')
  const state = await store.read()
  assert.deepEqual(state.attachments.map((a) => [a.name, a.status]), [['Ete-a-Paris-2.pdf', 'uploading'], ['ETE-A-PARIS-3.pdf', 'uploading']])
})

test('a name that was used earlier and is free can be used again', async () => {
  const { uploads, records } = setup()
  records.seed('publications/p1.json', { id: 'p1', added: [{ fileId: 'a', name: 'paper.pdf' }], removed: [] })
  assert.equal((await uploads.start({ name: 'paper.pdf', size: 10, photoSize: null })).name, 'paper.pdf')
})

test('deleteCopies deletes both private objects and leaves the attached file in the list', async () => {
  const { s3, uploads, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  for (const variant of ['original', 'photo.jpg']) s3.objects.set(`private/files/${id}/${variant}`, { size: 1 })
  await uploads.deleteCopies(id)
  assert.deepEqual([...s3.objects.keys()].filter((key) => key.includes(id)), [])
  assert.equal((await store.read()).attachments.length, 1)
})

test('start refuses a type that is not accepted, with a French reason', async () => {
  const { uploads } = setup()
  for (const name of ['a.html', 'a.svg', 'a.exe', 'noext']) {
    await assert.rejects(uploads.start({ name, size: 1, photoSize: null }), (e) => e.code === 'refused' && /type de fichier/.test(e.reason))
  }
})

test('links last 900 seconds and name one key and one part', async () => {
  const { uploads, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 40 * MiB, photoSize: null })
  const links = await uploads.links(id, [1, 3])
  assert.deepEqual(links.map((l) => l.part), [1, 3])
  const url = new URL(links[1].url)
  assert.equal(url.searchParams.get('X-Amz-Expires'), '900')
  assert.equal(url.pathname.endsWith(`/files/${id}/original`), true)
  assert.equal(url.searchParams.get('partNumber'), '3')
  const { uploadId } = (await store.read()).attachments[0]
  assert.equal(url.searchParams.get('uploadId'), uploadId)
  await assert.rejects(uploads.links(id, [4]), (e) => e.code === 'refused')
  await assert.rejects(uploads.links('nope', [1]), (e) => e.code === 'unknown')
})

test('missing lists only the parts not received', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 40 * MiB, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  assert.deepEqual(await uploads.missing(id), [1, 2, 3])
  s3.sendPart(uploadId, 1, 16 * MiB)
  s3.sendPart(uploadId, 3, 8 * MiB)
  assert.deepEqual(await uploads.missing(id), [2])
  s3.sendPart(uploadId, 2, 1) // received but cut short
  assert.deepEqual(await uploads.missing(id), [2])
})

test('missing reads every page of received parts', async () => {
  const { uploads, s3, store } = setup({ pageSize: 2 })
  const { id } = await uploads.start({ name: 'a.pdf', size: 80 * MiB, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  for (let n = 1; n <= 5; n += 1) s3.sendPart(uploadId, n, n < 5 ? 16 * MiB : 0)
  assert.deepEqual(await uploads.missing(id), [5])
})

test('complete refuses a file whose size differs, then accepts it once whole', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 20 * MiB, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  s3.sendPart(uploadId, 1, 16 * MiB)
  s3.sendPart(uploadId, 2, 3 * MiB)
  await assert.rejects(uploads.complete(id), (e) => e.code === 'incomplete')
  s3.sendPart(uploadId, 2, 4 * MiB)
  const done = await uploads.complete(id)
  assert.equal(done.status, 'ready')
  assert.equal((await store.read()).attachments[0].status, 'ready')
  assert.equal(s3.objects.get(`private/files/${id}/original`).size, 20 * MiB)
})

test('complete sends If-None-Match and never overwrites a finished file', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  s3.sendPart(uploadId, 1, 10)
  await uploads.complete(id)
  const sent = s3.calls.find((c) => c.name === 'CompleteMultipartUploadCommand')
  assert.equal(sent.input.IfNoneMatch, '*')
})

test('a second complete after a lost answer is still fine', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  s3.sendPart(uploadId, 1, 10)
  s3.put('private', `files/${id}/original`, PDF, 10) // finished, but the state never heard
  s3.uploads.delete(uploadId)
  assert.equal((await uploads.complete(id)).status, 'ready')
})

test('missing finds nothing left to send when the upload was completed but the state never heard', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  s3.put('private', `files/${id}/original`, PDF, 10)
  s3.uploads.delete(uploadId)
  assert.deepEqual(await uploads.missing(id), [])
  s3.objects.delete(`private/files/${id}/original`)
  await assert.rejects(uploads.missing(id), { name: 'NoSuchUpload' })
})

test('a pdf that is really html is refused and removed', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  s3.sendPart(uploadId, 1, 10)
  s3.willContain('private', `files/${id}/original`, '<html><script>')
  await assert.rejects(uploads.complete(id), (e) => e.code === 'refused')
  assert.deepEqual((await store.read()).attachments, [])
  assert.equal(s3.objects.has(`private/files/${id}/original`), false)
})

test('R35: a reduced photo is accepted only if it starts like a JPEG and is at most 1 MB', async () => {
  const start = async (ctx, photoSize) => ctx.uploads.start({ name: 'moi.png', size: 10, photoSize })
  const ctx = setup()
  await assert.rejects(start(ctx, 1_000_001), (e) => e.code === 'refused')
  await assert.rejects(ctx.uploads.start({ name: 'a.pdf', size: 10, photoSize: 5 }), (e) => e.code === 'refused')

  const good = await start(ctx, 1000)
  assert.match(good.photo.url, /files\/.+\/photo\.jpg/)
  // A finished photo cannot be replaced through the same link.
  assert.match(new URL(good.photo.url).searchParams.get('X-Amz-SignedHeaders'), /if-none-match/)
  assert.deepEqual(good.photo.headers, { 'Content-Type': 'image/jpeg', 'If-None-Match': '*' })
  const [{ uploadId }] = (await ctx.store.read()).attachments
  ctx.s3.sendPart(uploadId, 1, 10)
  await assert.rejects(ctx.uploads.complete(good.id), (e) => e.code === 'incomplete') // photo not sent yet
  ctx.s3.put('private', `files/${good.id}/photo.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]))
  assert.equal((await ctx.uploads.complete(good.id)).status, 'ready')

  const bad = await start(ctx, 1000)
  const uploadBad = (await ctx.store.read()).attachments.find((a) => a.id === bad.id).uploadId
  ctx.s3.sendPart(uploadBad, 1, 10)
  ctx.s3.put('private', `files/${bad.id}/photo.jpg`, Buffer.from('GIF89a....'))
  await assert.rejects(ctx.uploads.complete(bad.id), (e) => e.code === 'refused')
  assert.equal(ctx.s3.objects.has(`private/files/${bad.id}/photo.jpg`), false)

  const big = await start(ctx, 1000)
  const uploadBig = (await ctx.store.read()).attachments.find((a) => a.id === big.id).uploadId
  ctx.s3.sendPart(uploadBig, 1, 10)
  ctx.s3.put('private', `files/${big.id}/photo.jpg`, Buffer.from([0xff, 0xd8, 0xff]), 2_000_000)
  await assert.rejects(ctx.uploads.complete(big.id), (e) => e.code === 'refused')
})

test('a fresh photo link is signed like the first one, only while the photo is awaited', async () => {
  const ctx = setup()
  const { id } = await ctx.uploads.start({ name: 'moi.png', size: 10, photoSize: 1000 })
  const fresh = await ctx.uploads.photoLink(id)
  const url = new URL(fresh.url)
  assert.match(url.pathname, new RegExp(`files/${id}/photo\\.jpg$`))
  assert.equal(url.searchParams.get('X-Amz-Expires'), '900')
  assert.match(url.searchParams.get('X-Amz-SignedHeaders'), /if-none-match/)
  assert.deepEqual(fresh.headers, { 'Content-Type': 'image/jpeg', 'If-None-Match': '*' })

  const plain = await ctx.uploads.start({ name: 'a.pdf', size: 10, photoSize: null })
  await assert.rejects(ctx.uploads.photoLink(plain.id), (e) => e.code === 'refused')
  const [{ uploadId }] = (await ctx.store.read()).attachments.filter((a) => a.id === id)
  ctx.s3.sendPart(uploadId, 1, 10)
  ctx.s3.put('private', `files/${id}/photo.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
  await ctx.uploads.complete(id)
  await assert.rejects(ctx.uploads.photoLink(id), (e) => e.code === 'refused')
})

test('remove aborts an unfinished upload, deletes the objects and the attachment', async () => {
  const { uploads, s3, store } = setup()
  const { id } = await uploads.start({ name: 'a.pdf', size: 20 * MiB, photoSize: null })
  const { uploadId } = (await store.read()).attachments[0]
  await uploads.remove(id)
  assert.equal(s3.uploads.has(uploadId), false)
  assert.deepEqual((await store.read()).attachments, [])
  await uploads.remove(id) // twice is harmless
})

test('inspect gives the size and the first bytes of a private copy, or null when it is gone', async () => {
  const { s3, uploads } = setup()
  s3.put('private', 'files/f9/original', PDF)
  const found = await uploads.inspect('f9', 'original')
  assert.equal(found.size, PDF.length)
  assert.equal(Buffer.from(found.bytes).toString(), PDF.toString())
  assert.equal(await uploads.inspect('f9', 'photo.jpg'), null)
})

test('start keeps the name of the computer of the user beside the free name', async () => {
  const { uploads, store } = setup()
  await uploads.start({ name: 'C:\\x\\Mon article.pdf', size: 10, photoSize: null })
  // macOS sends an accented letter as two characters.
  await uploads.start({ name: 'Re\u0301sume\u0301.pdf', size: 10, photoSize: null })
  await uploads.start({ name: `${'a'.repeat(300)}.pdf`, size: 10, photoSize: null })
  const { attachments } = await store.read()
  assert.deepEqual([attachments[0].given, attachments[0].name], ['Mon article.pdf', 'Mon-article.pdf'])
  assert.equal(attachments[1].given, 'R\u00e9sum\u00e9.pdf')
  assert.equal(attachments[2].given.length, 255)
})

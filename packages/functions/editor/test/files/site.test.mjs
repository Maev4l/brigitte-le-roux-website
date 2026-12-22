import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CreateMultipartUploadCommand } from '@aws-sdk/client-s3'
import { makeSiteFiles, multipartEtag } from '../../lib/files/site.mjs'
import { MiB } from '../../lib/files/parts.mjs'
import { makeFakeS3 } from '../fakes/s3-client.mjs'

const GiB = 1024 * MiB

const setup = (options) => {
  const s3 = makeFakeS3(options)
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private', now: () => s3.clock ?? 0 })
  return { s3, siteFiles }
}

const placeArgs = (extra = {}) => ({
  fileId: 'f1', variant: 'original', name: 'big.zip', contentType: 'application/zip', size: 6 * GiB,
  progress: null, save: async () => {}, deadline: null, ...extra,
})

test('list gives name, size and etag from the listing, across pages', async () => {
  const { s3, siteFiles } = setup({ pageSize: 2 })
  for (const name of ['a.pdf', 'b.pdf', 'c.pdf']) s3.putSized('site', `data/${name}`, 5, `e-${name}`)
  s3.putSized('site', 'index.html', 5)
  assert.deepEqual(await siteFiles.list(), [
    { name: 'a.pdf', size: 5, etag: 'e-a.pdf' },
    { name: 'b.pdf', size: 5, etag: 'e-b.pdf' },
    { name: 'c.pdf', size: 5, etag: 'e-c.pdf' },
  ])
  assert.equal(s3.calls.some((c) => ['GetObjectCommand', 'HeadObjectCommand'].includes(c.name)), false)
})

test('R36: a 6 GB file is placed in parts of 512 MiB, 8 at a time', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 6 * GiB)
  const result = await siteFiles.place(placeArgs())
  assert.equal(result.done, true)
  assert.equal(s3.stats.copied, 12)
  assert.equal(s3.stats.maxInFlight, 8)
  const placed = s3.objects.get('site/data/big.zip')
  assert.equal(placed.size, 6 * GiB)
  assert.equal(placed.etag, result.etag)
  assert.match(result.etag, /-12$/)
  const complete = s3.calls.find((c) => c.name === 'CompleteMultipartUploadCommand')
  assert.equal(complete.input.IfNoneMatch, '*')
})

test('a small file is placed with one part', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 146_000_000)
  const result = await siteFiles.place(placeArgs({ size: 146_000_000, name: 'a.zip' }))
  assert.match(result.etag, /-1$/)
  assert.equal(s3.objects.get('site/data/a.zip').size, 146_000_000)
})

test('parts grow so that a 5 TB file needs at most 9000', async () => {
  const { s3, siteFiles } = setup()
  const size = 5 * 1024 * GiB
  s3.putSized('private', 'files/f1/original', size)
  await siteFiles.place(placeArgs({ size }))
  assert.ok(s3.stats.copied <= 9000 && s3.stats.copied > 8000)
})

test('the expected etag is the md5 of the joined part etags, then the count', () => {
  const one = '"' + 'ab'.repeat(16) + '"'
  assert.match(multipartEtag([one]), /^[0-9a-f]{32}-1$/)
  assert.notEqual(multipartEtag([one, one]), multipartEtag([one]))
})

test('a deadline in the middle returns done: false, and the next call copies only the rest', async () => {
  let clock = 0
  const s3 = makeFakeS3({ onCopyPart: () => { clock += 1 } })
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private', now: () => clock })
  s3.putSized('private', 'files/f1/original', 6 * GiB)
  let saved = null
  const save = async (progress) => { saved = progress }

  const first = await siteFiles.place(placeArgs({ deadline: 5, save }))
  assert.deepEqual(first, { done: false })
  assert.equal(s3.stats.copied, 5)
  assert.equal(s3.objects.has('site/data/big.zip'), false)
  assert.equal(Object.keys(saved.parts).length, 5)

  const second = await siteFiles.place(placeArgs({ progress: saved, save }))
  assert.equal(second.done, true)
  assert.equal(s3.stats.copied, 12)
  assert.equal(s3.calls.filter((c) => c.name === 'CreateMultipartUploadCommand').length, 1)
})

test('R30: the expected etag is saved before completing', async () => {
  const { s3 } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  const order = []
  const original = s3.send
  s3.send = async (command) => {
    if (command.constructor.name === 'CompleteMultipartUploadCommand') order.push('complete')
    return original(command)
  }
  const siteWithTrace = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private' })
  await siteWithTrace.place(placeArgs({ size: 1000, save: async (p) => { if (p.expected) order.push('saved-expected') } }))
  assert.deepEqual(order, ['saved-expected', 'complete'])
})

test('a copy left by a crash is recognized as ours and reused', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  let saved = null
  await siteFiles.place(placeArgs({ size: 1000, save: async (p) => { saved = p } }))
  const completes = s3.calls.filter((c) => c.name === 'CompleteMultipartUploadCommand').length
  const again = await siteFiles.place(placeArgs({ size: 1000, progress: saved }))
  assert.equal(again.done, true)
  assert.equal(again.etag, saved.expected)
  assert.equal(s3.calls.filter((c) => c.name === 'CompleteMultipartUploadCommand').length, completes)
})

test('another file of the same name is not reused and never overwritten', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  s3.putSized('site', 'data/big.zip', 1000, 'someone-elses')
  await assert.rejects(siteFiles.place(placeArgs({ size: 1000 })), (e) => e.code === 'taken')
  await assert.rejects(
    siteFiles.place(placeArgs({ size: 1000, progress: { uploadId: null, parts: {}, expected: 'other' } })),
    (e) => e.code === 'taken',
  )
  assert.equal(s3.objects.get('site/data/big.zip').etag, 'someone-elses')
})

test('a file that appears during the copy makes the completion fail as taken', async () => {
  const s3 = makeFakeS3({ onCopyPart: () => s3.putSized('site', 'data/big.zip', 1, 'late') })
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private' })
  s3.putSized('private', 'files/f1/original', 1000)
  await assert.rejects(siteFiles.place(placeArgs({ size: 1000 })), (e) => e.code === 'taken')
  assert.equal(s3.objects.get('site/data/big.zip').etag, 'late')
  assert.equal(s3.uploads.size, 0)
})

test('a taken name aborts the upload that was already open', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  s3.putSized('site', 'data/big.zip', 1000, 'someone-elses')
  const created = await s3.send(new CreateMultipartUploadCommand({ Bucket: 'site', Key: 'data/big.zip' }))
  await assert.rejects(
    siteFiles.place(placeArgs({ size: 1000, progress: { uploadId: created.UploadId, parts: {}, expected: null } })),
    (e) => e.code === 'taken',
  )
  assert.equal(s3.uploads.size, 0)
})

test('S4: takeOff deletes only the copy whose etag was saved', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('site', 'data/a.pdf', 5, 'mine-1')
  await siteFiles.takeOff({ name: 'a.pdf', etag: 'other' })
  assert.equal(s3.objects.has('site/data/a.pdf'), true)
  await siteFiles.takeOff({ name: 'a.pdf', etag: 'mine-1' })
  assert.equal(s3.objects.has('site/data/a.pdf'), false)
  await siteFiles.takeOff({ name: 'a.pdf', etag: 'mine-1' }) // already gone
})

test('S4: takeOff leaves a file that replaced ours between the listing and the delete', async () => {
  const s3 = makeFakeS3()
  const send = s3.send
  s3.send = async (command) => {
    if (command.constructor.name === 'DeleteObjectCommand') s3.putSized('site', 'data/a.pdf', 7, 'theirs-1')
    return send(command)
  }
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private' })
  s3.putSized('site', 'data/a.pdf', 5, 'mine-1')
  await siteFiles.takeOff({ name: 'a.pdf', etag: 'mine-1' })
  assert.equal(s3.objects.get('site/data/a.pdf').etag, 'theirs-1')
})

test('takeOff does not touch a file whose name only starts the same', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('site', 'data/a.pdf.bak', 5, 'mine-1')
  await siteFiles.takeOff({ name: 'a.pdf', etag: 'mine-1' })
  assert.equal(s3.objects.has('site/data/a.pdf.bak'), true)
})

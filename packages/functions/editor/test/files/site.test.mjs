import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CreateMultipartUploadCommand } from '@aws-sdk/client-s3'
import { multipartEtag } from '../../lib/files/copy.mjs'
import { makeSiteFiles } from '../../lib/files/site.mjs'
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

// Every part was copied and saved, then S3 dropped the upload before it was completed.
const droppedBeforeCompletion = async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  const saved = saver()
  const { send } = s3
  s3.send = async (command) => {
    if (command.constructor.name === 'CompleteMultipartUploadCommand') throw new Error('the function died')
    return send(command)
  }
  await assert.rejects(siteFiles.place(placeArgs({ size: 1000, save: saved.save })), /died/)
  s3.send = send
  s3.uploads.clear()
  return { s3, siteFiles, saved }
}

test('a new file whose finished copy S3 has dropped is copied again, not said to be taken', async () => {
  const { s3, siteFiles, saved } = await droppedBeforeCompletion()
  const result = await siteFiles.place(placeArgs({ size: 1000, ...saved }))
  assert.equal(result.done, true)
  assert.equal(s3.objects.get('site/data/big.zip').etag, result.etag)
  assert.equal(s3.uploads.size, 0)
})

test('a refused completion while the name is still free makes the copy again', async () => {
  const { s3, siteFiles } = setup()
  s3.putSized('private', 'files/f1/original', 1000)
  const { send } = s3
  s3.send = async (command) => {
    if (command.constructor.name !== 'CompleteMultipartUploadCommand') return send(command)
    s3.send = send
    throw Object.assign(new Error('conflict'), { name: 'ConditionalRequestConflict', $metadata: { httpStatusCode: 409 } })
  }
  assert.equal((await siteFiles.place(placeArgs({ size: 1000 }))).done, true)
  assert.equal(s3.objects.has('site/data/big.zip'), true)
  assert.equal(s3.uploads.size, 0)
})

test('a new file whose copy keeps being dropped fails, without being said to be taken', async () => {
  const { s3, siteFiles, saved } = await droppedBeforeCompletion()
  const { send } = s3
  s3.send = async (command) => {
    if (command.constructor.name === 'CompleteMultipartUploadCommand') s3.uploads.clear()
    return send(command)
  }
  await assert.rejects(siteFiles.place(placeArgs({ size: 1000, ...saved })), /could not be completed/)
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

const START = Date.parse('2026-12-21T10:00:00.000Z')

// The site holds data/paper.pdf, and the user attached a new version of it.
const published = (options) => {
  const s3 = makeFakeS3(options)
  s3.clock = START
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private', now: () => s3.clock })
  s3.putSized('site', 'data/paper.pdf', 1000, 'old')
  s3.putSized('private', 'files/f1/original', 2000)
  return { s3, siteFiles }
}

const saver = () => {
  const saved = { progress: null }
  saved.save = async (progress) => { saved.progress = progress }
  return saved
}

const prepareArgs = (extra = {}) => ({
  fileId: 'f1', variant: 'original', name: 'paper.pdf', contentType: 'application/pdf', size: 2000,
  progress: null, save: async () => {}, deadline: null, ...extra,
})

const archiveArgs = (extra = {}) => ({
  name: 'paper.pdf', etag: 'old', size: 1000, progress: null, save: async () => {}, deadline: null, ...extra,
})

const sent = (s3, name) => s3.calls.filter((c) => c.name === name)
const online = (s3) => s3.objects.get('site/data/paper.pdf')

test('a prepared replacement is not visible until it is swapped', async () => {
  const { s3, siteFiles } = published()
  const { done, prepared } = await siteFiles.prepare(prepareArgs())
  assert.equal(done, true)
  assert.equal(online(s3).etag, 'old')
  assert.equal(sent(s3, 'CompleteMultipartUploadCommand').length, 0)

  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'done')
  assert.equal(online(s3).etag, prepared.expected)
  assert.equal(online(s3).size, 2000)
  const [completion] = sent(s3, 'CompleteMultipartUploadCommand')
  assert.equal(completion.input.IfMatch, '"old"')
  assert.equal('IfNoneMatch' in completion.input, false)
})

test('swapping twice is the same as once', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' })
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'done')
  assert.equal([...s3.objects.keys()].filter((k) => k.startsWith('site/')).length, 1)
  assert.equal(online(s3).etag, prepared.expected)
})

test('a file that changed is not swapped', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  s3.putSized('site', 'data/paper.pdf', 1000, 'newer')
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'changed')
  assert.equal(online(s3).etag, 'newer')
  // The same copy still serves once the newer version has been dealt with.
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'newer' }), 'done')
})

test('a file that changes right before the completion is reported as changed', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  const send = s3.send
  s3.send = async (command) => {
    if (command.constructor.name === 'CompleteMultipartUploadCommand') s3.putSized('site', 'data/paper.pdf', 7, 'late')
    return send(command)
  }
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'changed')
  assert.equal(online(s3).etag, 'late')
})

test('a file that disappeared is reported as changed, and swapped with current null', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  s3.objects.delete('site/data/paper.pdf')
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'changed')
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: null }), 'done')
  assert.equal(online(s3).etag, prepared.expected)
  assert.equal(sent(s3, 'CompleteMultipartUploadCommand').at(-1).input.IfNoneMatch, '*')
})

test('a prepared copy that no longer exists is reported as gone', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  await siteFiles.abandon({ name: 'paper.pdf', uploadId: prepared.uploadId })
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'gone')
  assert.equal(online(s3).etag, 'old')
})

test('a conflict while the version is still the same gives gone, and drops the upload', async () => {
  const { s3, siteFiles } = published()
  const { prepared } = await siteFiles.prepare(prepareArgs())
  const send = s3.send
  s3.send = async (command) => {
    if (command.constructor.name !== 'CompleteMultipartUploadCommand') return send(command)
    throw Object.assign(new Error('conflict'), { name: 'ConditionalRequestConflict', $metadata: { httpStatusCode: 409 } })
  }
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'gone')
  assert.equal(s3.uploads.size, 0)
  assert.equal(online(s3).etag, 'old')
})

test('a 6 GB file is archived in parts, under its name and the date', async () => {
  const { s3, siteFiles } = published()
  s3.putSized('site', 'data/paper.pdf', 6 * GiB, 'old')
  const result = await siteFiles.archive(archiveArgs({ size: 6 * GiB }))
  assert.deepEqual(result, { done: true, key: 'archives/2026-12-21T10-00-00-000Z/paper.pdf' })
  const copy = s3.objects.get(`private/${result.key}`)
  assert.equal(copy.size, 6 * GiB)
  assert.equal(copy.contentType, 'application/pdf')
  const parts = sent(s3, 'UploadPartCopyCommand')
  assert.equal(parts.length, 12)
  assert.ok(parts.every((c) => c.input.CopySourceIfMatch === '"old"'))
  assert.equal(online(s3).etag, 'old')
})

test('a name with & and a type that is not known is archived', async () => {
  const { s3, siteFiles } = published()
  s3.putSized('site', 'data/MPs&Globalisation.dat', 10, 'old')
  const { key } = await siteFiles.archive(archiveArgs({ name: 'MPs&Globalisation.dat', size: 10 }))
  assert.equal(s3.objects.get(`private/${key}`).contentType, 'application/octet-stream')
  assert.equal(sent(s3, 'UploadPartCopyCommand')[0].input.CopySource, 'site/data/MPs%26Globalisation.dat')
})

test('a 6 GB replacement is prepared in parts and swapped in one step', async () => {
  const { s3, siteFiles } = published()
  s3.putSized('private', 'files/f1/original', 6 * GiB)
  const { prepared } = await siteFiles.prepare(prepareArgs({ size: 6 * GiB }))
  assert.equal(sent(s3, 'UploadPartCopyCommand').length, 12)
  assert.equal(await siteFiles.swap({ name: 'paper.pdf', prepared, current: 'old' }), 'done')
  assert.equal(sent(s3, 'CompleteMultipartUploadCommand').length, 1)
  assert.equal(online(s3).size, 6 * GiB)
})

test('two versions of one file are two archived files', async () => {
  const { s3, siteFiles } = published()
  const first = await siteFiles.archive(archiveArgs())
  s3.clock += 1000
  s3.putSized('site', 'data/paper.pdf', 1000, 'newer')
  const second = await siteFiles.archive(archiveArgs({ etag: 'newer' }))
  assert.notEqual(first.key, second.key)
  assert.equal(s3.objects.has(`private/${first.key}`), true)
  assert.equal(s3.objects.has(`private/${second.key}`), true)
})

test('archiving a version that is no longer there says changed', async () => {
  const { s3, siteFiles } = published()
  await assert.rejects(siteFiles.archive(archiveArgs({ etag: 'older' })), (e) => e.code === 'changed')
  s3.objects.delete('site/data/paper.pdf')
  await assert.rejects(siteFiles.archive(archiveArgs()), (e) => e.code === 'changed')
  assert.equal(s3.uploads.size, 0)
})

test('a file that changes during its archiving says changed and leaves no upload', async () => {
  const s3 = makeFakeS3({ onCopyPart: () => s3.putSized('site', 'data/paper.pdf', 1000, 'late') })
  const siteFiles = makeSiteFiles({ client: s3, siteBucket: 'site', privateBucket: 'private' })
  s3.putSized('site', 'data/paper.pdf', 1000, 'old')
  await assert.rejects(siteFiles.archive(archiveArgs()), (e) => e.code === 'changed')
  assert.equal(s3.uploads.size, 0)
})

test('a long archive goes on where it stopped, under the same key', async () => {
  const { s3, siteFiles } = published({ onCopyPart: () => { s3.clock += 1 } })
  s3.putSized('site', 'data/paper.pdf', 6 * GiB, 'old')
  const saved = saver()
  const first = await siteFiles.archive(archiveArgs({ size: 6 * GiB, save: saved.save, deadline: START + 5 }))
  assert.deepEqual(first, { done: false })
  const second = await siteFiles.archive(archiveArgs({ size: 6 * GiB, save: saved.save, progress: saved.progress }))
  assert.deepEqual(second, { done: true, key: 'archives/2026-12-21T10-00-00-000Z/paper.pdf' })
  assert.equal(sent(s3, 'CreateMultipartUploadCommand').length, 1)
  assert.equal(sent(s3, 'UploadPartCopyCommand').length, 12)
})

test('an archive that was already completed is not made again', async () => {
  const { s3, siteFiles } = published()
  const saved = saver()
  const first = await siteFiles.archive(archiveArgs({ save: saved.save }))
  s3.clock += 1000
  const again = await siteFiles.archive(archiveArgs({ save: saved.save, progress: saved.progress }))
  assert.deepEqual(again, first)
  assert.equal(sent(s3, 'CreateMultipartUploadCommand').length, 1)
})

test('the saved copy of an older version is not mixed with the newer one', async () => {
  const { s3, siteFiles } = published({ onCopyPart: () => { s3.clock += 1 } })
  s3.putSized('site', 'data/paper.pdf', 6 * GiB, 'old')
  const saved = saver()
  await siteFiles.archive(archiveArgs({ size: 6 * GiB, save: saved.save, deadline: START + 5 }))
  s3.putSized('site', 'data/paper.pdf', 6 * GiB, 'newer')
  const result = await siteFiles.archive(archiveArgs({ etag: 'newer', size: 6 * GiB, progress: saved.progress }))
  assert.equal(result.done, true)
  assert.notEqual(result.key, saved.progress.key)
  assert.equal(s3.uploads.size, 0)
})

test('abandonArchive drops an unfinished copy, also when it is already gone', async () => {
  const { s3, siteFiles } = published({ onCopyPart: () => { s3.clock += 1 } })
  s3.putSized('site', 'data/paper.pdf', 6 * GiB, 'old')
  const saved = saver()
  await siteFiles.archive(archiveArgs({ size: 6 * GiB, save: saved.save, deadline: START + 5 }))
  await siteFiles.abandonArchive(saved.progress)
  assert.equal(s3.uploads.size, 0)
  await siteFiles.abandonArchive(saved.progress)
})

test('a saved copy that S3 has dropped is started again', async () => {
  const dropped = { uploadId: 'unknown', parts: {}, expected: null }
  const { s3, siteFiles } = published()
  const archived = await siteFiles.archive(archiveArgs({
    progress: { ...dropped, key: 'archives/x/paper.pdf', etag: 'old' },
  }))
  assert.equal(archived.done, true)
  const prepared = await siteFiles.prepare(prepareArgs({ progress: dropped }))
  assert.equal(prepared.done, true)
  assert.notEqual(prepared.prepared.uploadId, 'unknown')
  s3.putSized('private', 'files/f1/original', 1000)
  const placed = await siteFiles.place(placeArgs({ name: 'new.zip', size: 1000, progress: dropped }))
  assert.equal(placed.done, true)
})

test('an archive dropped by S3 after all its parts were copied is started again', async () => {
  const { s3, siteFiles } = published()
  const result = await siteFiles.archive(archiveArgs({
    progress: { uploadId: 'unknown', parts: { 1: '"00"' }, expected: null, key: 'archives/x/paper.pdf', etag: 'old' },
  }))
  assert.equal(result.done, true)
  assert.equal(s3.objects.has(`private/${result.key}`), true)
})

test('takeOff says whether the file is gone', async () => {
  const { s3, siteFiles } = published()
  assert.equal(await siteFiles.takeOff({ name: 'paper.pdf', etag: 'newer' }), 'changed')
  assert.equal(online(s3).etag, 'old')
  assert.equal(await siteFiles.takeOff({ name: 'paper.pdf', etag: 'old' }), 'done')
  assert.equal(online(s3), undefined)
  assert.equal(await siteFiles.takeOff({ name: 'paper.pdf', etag: 'old' }), 'done')
})

// The function's role may only write a new object in the archive, never over one.
test('an archive is completed only where nothing is', async () => {
  const { s3, siteFiles } = published()
  const { key } = await siteFiles.archive(archiveArgs())
  const [completion] = sent(s3, 'CompleteMultipartUploadCommand')
  assert.equal(completion.input.Key, key)
  assert.equal(completion.input.IfNoneMatch, '*')
})

// A client whose answer to the completion is lost, so that the retry is refused.
const refusedRetry = (s3) => ({
  send: async (command) => {
    const out = await s3.send(command)
    if (command.constructor.name !== 'CompleteMultipartUploadCommand') return out
    throw Object.assign(new Error('PreconditionFailed'), { name: 'PreconditionFailed', $metadata: { httpStatusCode: 412 } })
  },
})

test('a refused completion of an archive that is already there is done', async () => {
  const { s3 } = published()
  const siteFiles = makeSiteFiles({ client: refusedRetry(s3), siteBucket: 'site', privateBucket: 'private', now: () => START })
  const result = await siteFiles.archive(archiveArgs())
  assert.equal(result.done, true)
  assert.equal(s3.objects.has(`private/${result.key}`), true)
})

test('a refused completion over another object is a failure, which leaves it alone', async () => {
  const { s3, siteFiles } = published()
  const key = 'archives/x/paper.pdf'
  s3.putSized('private', key, 5, 'other')
  const progress = { uploadId: 'unknown', parts: {}, expected: null, key, etag: 'old' }
  await assert.rejects(siteFiles.archive(archiveArgs({ progress })), { name: 'PreconditionFailed' })
  assert.equal(s3.objects.get(`private/${key}`).etag, 'other')
})

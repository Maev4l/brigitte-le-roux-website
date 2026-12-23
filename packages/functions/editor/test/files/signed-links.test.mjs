import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PutObjectCommand, UploadPartCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { makeS3Client } from '../../lib/files/s3-client.mjs'
import { makeUploads } from '../../lib/files/uploads.mjs'

const client = makeS3Client({
  region: 'eu-central-1',
  credentials: { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake' },
})

for (const [name, command] of [
  ['part', new UploadPartCommand({ Bucket: 'b', Key: 'k', UploadId: 'u', PartNumber: 1 })],
  ['photo', new PutObjectCommand({ Bucket: 'b', Key: 'k', ContentType: 'image/jpeg' })],
]) {
  test(`the signed ${name} link carries no checksum`, async () => {
    const url = new URL(await getSignedUrl(client, command, { expiresIn: 60 }))
    const names = [...url.searchParams.keys()].map((key) => key.toLowerCase())
    assert.deepEqual(names.filter((key) => key.includes('checksum')), [])
  })
}

const uploads = makeUploads({ client, bucket: 'b' })
const minutes = (n) => n * 60_000
const start = Date.parse('2026-01-01T12:00:00Z')

// The end of a link's validity, read from what was signed into it.
const expiry = (link) => {
  const params = new URL(link).searchParams
  const signed = params.get('X-Amz-Date').replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z')
  return Date.parse(signed) + Number(params.get('X-Amz-Expires')) * 1000
}

test('the link to view a private file stays the same between two polls', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: start })
  const first = await uploads.viewLink('id', 'original')
  t.mock.timers.setTime(start + 3000)
  assert.equal(await uploads.viewLink('id', 'original'), first)
})

test('a view link is renewed in time and stays short-lived', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: start })
  const first = await uploads.viewLink('id', 'original')
  // Just before the renewal, the link handed out still has long enough to load a picture.
  for (const now of [start, start + minutes(5) - 1]) {
    t.mock.timers.setTime(now)
    const left = expiry(await uploads.viewLink('id', 'original')) - now
    assert.ok(left >= minutes(15), `only ${left} ms left`)
    assert.ok(left <= minutes(20), `valid for ${left} ms`)
  }
  t.mock.timers.setTime(start + minutes(5))
  assert.notEqual(await uploads.viewLink('id', 'original'), first)
})

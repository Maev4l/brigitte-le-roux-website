import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PutObjectCommand, UploadPartCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { makeS3Client } from '../../lib/files/s3-client.mjs'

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

import { createHash } from 'node:crypto'
import {
  AbortMultipartUploadCommand,
  CreateMultipartUploadCommand,
  UploadPartCopyCommand,
} from '@aws-sdk/client-s3'
import { MiB, planParts } from './parts.mjs'

export const COPY_PART_MIN = 512 * MiB
const COPY_CONCURRENCY = 8

export const unquote = (etag) => String(etag).replace(/^"|"$/g, '')

// What S3 gives a multipart object: the MD5 of the joined binary part ETags, then the part count.
export const multipartEtag = (partEtags) => {
  const joined = Buffer.concat(partEtags.map((etag) => Buffer.from(unquote(etag), 'hex')))
  return `${createHash('md5').update(joined).digest('hex')}-${partEtags.length}`
}

// The saved parts, `{ number: etag }`, as a completion wants them.
export const orderedParts = (parts) =>
  Object.entries(parts)
    .map(([number, etag]) => ({ PartNumber: Number(number), ETag: etag }))
    .sort((a, b) => a.PartNumber - b.PartNumber)

export const abortUpload = async (client, { bucket, key }, uploadId) => {
  try {
    await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
  } catch (error) {
    if (error?.name !== 'NoSuchUpload') throw error
  }
}

// S3 wants the copy source URL-encoded, and names of the site may hold reserved characters.
const copySource = ({ bucket, key }) => `${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`

// A multipart copy that can stop at a deadline and go on later from what `save` was given.
// It leaves the upload open: nothing is visible until the caller completes it.
export const copyParts = async ({
  client, source, target, contentType, size, progress, save, deadline, now,
}) => {
  const from = `${source.bucket}/${source.key}@${source.etag ?? ''}`

  const run = async (saved) => {
    const work = { from, uploadId: saved?.uploadId ?? null, parts: { ...saved?.parts }, expected: null }
    let saving = Promise.resolve()
    const persist = () => {
      const snapshot = structuredClone(work)
      saving = saving.then(() => save(snapshot))
      return saving
    }

    if (!work.uploadId) {
      const created = await client.send(
        new CreateMultipartUploadCommand({ Bucket: target.bucket, Key: target.key, ContentType: contentType }),
      )
      work.uploadId = created.UploadId
      await persist()
    }

    const { partSize, parts } = planParts(size, COPY_PART_MIN)
    const pending = []
    for (let n = 1; n <= parts; n += 1) if (!work.parts[n]) pending.push(n)

    const copy = async (n) => {
      const start = (n - 1) * partSize
      const out = await client.send(
        new UploadPartCopyCommand({
          Bucket: target.bucket,
          Key: target.key,
          UploadId: work.uploadId,
          PartNumber: n,
          CopySource: copySource(source),
          ...(source.etag && { CopySourceIfMatch: `"${source.etag}"` }),
          ...(parts > 1 && { CopySourceRange: `bytes=${start}-${Math.min(size, start + partSize) - 1}` }),
        }),
      )
      work.parts[n] = out.CopyPartResult.ETag
      await persist()
    }

    let next = 0
    const worker = async () => {
      while (next < pending.length) {
        if (deadline != null && now() >= deadline) return
        await copy(pending[next++])
      }
    }
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(COPY_CONCURRENCY, pending.length) }, worker),
    )
    // Also before a failure: a late write must not overwrite what a new attempt saves.
    await saving
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    const done = Object.keys(work.parts).length >= parts
    if (done) {
      work.expected = multipartEtag(orderedParts(work.parts).map((p) => p.ETag))
      await persist()
    }
    return { done, uploadId: work.uploadId, parts: work.parts, expected: work.expected }
  }

  let saved = progress
  // Parts of another source must never end up in the same file.
  if (saved?.uploadId && saved.from && saved.from !== from) {
    await abortUpload(client, target, saved.uploadId)
    saved = null
  }
  try {
    return await run(saved)
  } catch (error) {
    // S3 has dropped the saved upload: once more from the start.
    if (!saved?.uploadId || error?.name !== 'NoSuchUpload') throw error
    return run(null)
  }
}

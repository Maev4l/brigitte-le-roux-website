import { createHash } from 'node:crypto'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  UploadPartCopyCommand,
} from '@aws-sdk/client-s3'
import { isPreconditionFailure } from '../store/bucket.mjs'
import { MiB, planParts } from './parts.mjs'

export const COPY_PART_MIN = 512 * MiB
const COPY_CONCURRENCY = 8
const DATA = 'data/'

const unquote = (etag) => String(etag).replace(/^"|"$/g, '')

export const takenError = (name) => Object.assign(new Error(`${name} already exists on the site`), { code: 'taken' })

// What S3 gives a multipart object: the MD5 of the joined binary part ETags, then the part count.
export const multipartEtag = (partEtags) => {
  const joined = Buffer.concat(partEtags.map((etag) => Buffer.from(unquote(etag), 'hex')))
  return `${createHash('md5').update(joined).digest('hex')}-${partEtags.length}`
}

export const makeSiteFiles = ({ client, siteBucket, privateBucket, now = Date.now }) => {
  // The site bucket is only ever listed: size and ETag come from the listing.
  const listing = async (prefix) => {
    const found = []
    let token
    do {
      const out = await client.send(
        new ListObjectsV2Command({ Bucket: siteBucket, Prefix: prefix, ContinuationToken: token }),
      )
      for (const item of out.Contents ?? []) {
        if (item.Key.endsWith('/')) continue
        found.push({ name: item.Key.slice(DATA.length), size: item.Size, etag: unquote(item.ETag) })
      }
      token = out.NextContinuationToken
    } while (token)
    return found
  }

  const find = async (name) => (await listing(`${DATA}${name}`)).find((file) => file.name === name) ?? null

  const abort = async (key, uploadId) => {
    try {
      await client.send(new AbortMultipartUploadCommand({ Bucket: siteBucket, Key: key, UploadId: uploadId }))
    } catch (error) {
      if (error?.name !== 'NoSuchUpload') throw error
    }
  }

  const place = async ({ fileId, variant, name, contentType, size, progress, save, deadline }) => {
    const key = `${DATA}${name}`
    const found = await find(name)
    // The ETag was saved before completing, so a copy left by a crash is ours.
    if (found && progress?.expected && found.etag === progress.expected) {
      return { done: true, etag: found.etag }
    }
    if (found) {
      if (progress?.uploadId) await abort(key, progress.uploadId)
      throw takenError(name)
    }

    const work = { uploadId: progress?.uploadId ?? null, parts: { ...progress?.parts }, expected: null }
    let saving = Promise.resolve()
    const persist = () => {
      const snapshot = structuredClone(work)
      saving = saving.then(() => save(snapshot))
      return saving
    }

    if (!work.uploadId) {
      const created = await client.send(
        new CreateMultipartUploadCommand({ Bucket: siteBucket, Key: key, ContentType: contentType }),
      )
      work.uploadId = created.UploadId
      await persist()
    }

    const { partSize, parts } = planParts(size, COPY_PART_MIN)
    const pending = []
    for (let n = 1; n <= parts; n += 1) if (!work.parts[n]) pending.push(n)

    const copy = async (n) => {
      const from = (n - 1) * partSize
      const out = await client.send(
        new UploadPartCopyCommand({
          Bucket: siteBucket,
          Key: key,
          UploadId: work.uploadId,
          PartNumber: n,
          CopySource: `${privateBucket}/files/${fileId}/${variant}`,
          ...(parts > 1 && { CopySourceRange: `bytes=${from}-${Math.min(size, from + partSize) - 1}` }),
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
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    await saving
    if (Object.keys(work.parts).length < parts) return { done: false }

    const ordered = Array.from({ length: parts }, (_, i) => ({ PartNumber: i + 1, ETag: work.parts[i + 1] }))
    work.expected = multipartEtag(ordered.map((p) => p.ETag))
    await persist()

    try {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: siteBucket,
          Key: key,
          UploadId: work.uploadId,
          IfNoneMatch: '*',
          MultipartUpload: { Parts: ordered },
        }),
      )
    } catch (error) {
      // Lost the race, or a retry of a completion that did succeed.
      if (!isPreconditionFailure(error) && error?.name !== 'NoSuchUpload') throw error
      const current = await find(name)
      if (current?.etag === work.expected) return { done: true, etag: work.expected }
      await abort(key, work.uploadId)
      throw takenError(name)
    }
    return { done: true, etag: work.expected }
  }

  return {
    list: () => listing(DATA),
    place,
    abandon: ({ name, uploadId }) => abort(`${DATA}${name}`, uploadId),
    // Only the copy that was ours: another file may have taken the name since, even
    // between the listing and the delete, which the condition covers.
    takeOff: async ({ name, etag }) => {
      const found = await find(name)
      if (!found || found.etag !== unquote(etag)) return
      try {
        await client.send(new DeleteObjectCommand({ Bucket: siteBucket, Key: `${DATA}${name}`, IfMatch: `"${found.etag}"` }))
      } catch (error) {
        if (!isPreconditionFailure(error) && error?.name !== 'NoSuchKey') throw error
      }
    },
  }
}

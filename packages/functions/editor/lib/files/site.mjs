import {
  CompleteMultipartUploadCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3'
import { isPreconditionFailure } from '../store/bucket.mjs'
import { abortUpload, copyParts, orderedParts, unquote } from './copy.mjs'
import { typeOf } from './types.mjs'

const DATA = 'data/'
const ARCHIVES = 'archives/'

export const changedError = (name) => Object.assign(new Error(`${name} has changed on the site`), { code: 'changed' })

export const takenError = (name) => Object.assign(new Error(`${name} already exists on the site`), { code: 'taken' })

export const makeSiteFiles = ({ client, siteBucket, privateBucket, now = Date.now }) => {
  // Size and ETag of the site's files come from the listing.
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

  const abort = (key, uploadId) => abortUpload(client, { bucket: siteBucket, key }, uploadId)

  const abortArchive = ({ key, uploadId }) => abortUpload(client, { bucket: privateBucket, key }, uploadId)

  const complete = ({ bucket, key, uploadId, parts, ...condition }) =>
    client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        ...condition,
        MultipartUpload: { Parts: orderedParts(parts) },
      }),
    )

  // A file the user attached, copied next to its name on the site without being visible.
  const copyAttached = ({ fileId, variant, name, contentType, size, progress, save, deadline }) =>
    copyParts({
      client,
      source: { bucket: privateBucket, key: `files/${fileId}/${variant}` },
      target: { bucket: siteBucket, key: `${DATA}${name}` },
      contentType,
      size,
      progress,
      save,
      deadline,
      now,
    })

  const place = async (file) => {
    const { name, progress } = file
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

    // Null when the copy has to be made again.
    const attempt = async (from) => {
      const { done, uploadId, parts, expected } = await copyAttached({ ...file, progress: from })
      if (!done) return { done: false }
      try {
        await complete({ bucket: siteBucket, key, uploadId, parts, IfNoneMatch: '*' })
      } catch (error) {
        // Lost the race, or a retry of a completion that did succeed.
        if (!isPreconditionFailure(error) && error?.name !== 'NoSuchUpload') throw error
        const current = await find(name)
        if (current?.etag === expected) return { done: true, etag: expected }
        await abort(key, uploadId)
        if (current) throw takenError(name)
        // The name is still free: S3 has dropped the upload, or wants it made again.
        return null
      }
      return { done: true, etag: expected }
    }

    const outcome = (await attempt(progress)) ?? (await attempt(null))
    if (!outcome) throw new Error(`the copy of ${name} could not be completed`)
    return outcome
  }

  const prepare = async (file) => {
    const { done, uploadId, parts, expected } = await copyAttached(file)
    return done ? { done, prepared: { uploadId, parts, expected } } : { done }
  }

  // Puts a prepared copy in place of the version `current`, or of no file when it is null.
  const swap = async ({ name, prepared, current }) => {
    const key = `${DATA}${name}`
    const { uploadId, parts, expected } = prepared
    const etag = current == null ? null : unquote(current)
    const found = await find(name)
    if (found?.etag === expected) {
      await abort(key, uploadId)
      return 'done'
    }
    if ((found?.etag ?? null) !== etag) return 'changed'
    try {
      await complete({
        bucket: siteBucket,
        key,
        uploadId,
        parts,
        ...(etag === null ? { IfNoneMatch: '*' } : { IfMatch: `"${etag}"` }),
      })
    } catch (error) {
      const refused = isPreconditionFailure(error) || error?.name === 'NoSuchKey'
      if (!refused && error?.name !== 'NoSuchUpload') throw error
      const after = (await find(name))?.etag ?? null
      if (after === expected) return 'done'
      if (error.name === 'NoSuchUpload') return 'gone'
      if (after !== etag) return 'changed'
      // Refused although the version is the same: S3 wants such an upload made again.
      await abort(key, uploadId)
      return 'gone'
    }
    return 'done'
  }

  const archived = async (key) => {
    try {
      const head = await client.send(new HeadObjectCommand({ Bucket: privateBucket, Key: key }))
      return unquote(head.ETag)
    } catch (error) {
      if (error?.$metadata?.httpStatusCode !== 404) throw error
      return null
    }
  }

  // Copies the version `etag` of a file of the site to the private bucket, under the date.
  const archive = async ({ name, etag, size, progress, save, deadline }) => {
    const version = unquote(etag)
    if ((await find(name))?.etag !== version) throw changedError(name)

    // What was saved for another version of the file is of no use for this one.
    const saved = progress?.etag === version ? progress : null
    if (!saved && progress?.uploadId) await abortArchive(progress)
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
    const key = saved?.key ?? `${ARCHIVES}${stamp}/${name}`
    const completedBefore = async (work) => Boolean(work?.expected) && (await archived(key)) === work.expected
    if (await completedBefore(saved)) return { done: true, key }

    let latest = saved
    const keep = (work) => {
      latest = { ...work, key, etag: version }
      return save(latest)
    }
    const attempt = async (from) => {
      const copied = await copyParts({
        client,
        source: { bucket: siteBucket, key: `${DATA}${name}`, etag: version },
        target: { bucket: privateBucket, key },
        // A multipart copy does not keep the type of its source.
        contentType: typeOf(name)?.contentType ?? 'application/octet-stream',
        size,
        progress: from,
        save: keep,
        deadline,
        now,
      })
      if (!copied.done) return { done: false }
      try {
        // The function's role is denied writing over an archived file: the condition is required.
        await complete({ bucket: privateBucket, key, uploadId: copied.uploadId, parts: copied.parts, IfNoneMatch: '*' })
      } catch (error) {
        // A retry of a completion that did succeed finds our own copy there.
        if (!isPreconditionFailure(error) || (await archived(key)) !== copied.expected) throw error
      }
      return { done: true, key }
    }

    try {
      try {
        return await attempt(saved)
      } catch (error) {
        if (error?.name !== 'NoSuchUpload' || !saved) throw error
        if (await completedBefore(latest)) return { done: true, key }
        return await attempt(null)
      }
    } catch (error) {
      if ((await find(name))?.etag === version) throw error
      if (latest?.uploadId) await abortArchive({ key, uploadId: latest.uploadId })
      throw changedError(name)
    }
  }

  return {
    list: () => listing(DATA),
    find,
    place,
    prepare,
    swap,
    archive,
    abandonArchive: abortArchive,
    abandon: ({ name, uploadId }) => abort(`${DATA}${name}`, uploadId),
    // Only the version that was meant: another file may have taken the name since, even
    // between the listing and the delete, which the condition covers.
    takeOff: async ({ name, etag }) => {
      const found = await find(name)
      if (!found) return 'done'
      if (found.etag !== unquote(etag)) return 'changed'
      try {
        await client.send(new DeleteObjectCommand({ Bucket: siteBucket, Key: `${DATA}${name}`, IfMatch: `"${found.etag}"` }))
      } catch (error) {
        if (!isPreconditionFailure(error) && error?.name !== 'NoSuchKey') throw error
        return (await find(name)) ? 'changed' : 'done'
      }
      return 'done'
    },
  }
}

import { createHash } from 'node:crypto'

const MiB = 1024 * 1024
const md5 = (data) => createHash('md5').update(data)
const quoted = (etag) => `"${etag}"`

const failure = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } })

// In-memory S3 that answers the commands the file modules send. Sizes are tracked,
// content only when a test gives bytes, so a 6 GB object costs nothing.
export const makeFakeS3 = ({ pageSize = 1000, onCopyPart } = {}) => {
  const objects = new Map()
  const uploads = new Map()
  const calls = []
  const contents = new Map()
  let counter = 0
  let inFlight = 0
  const stats = { maxInFlight: 0, copied: 0 }
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  const at = (bucket, key) => `${bucket}/${key}`

  const handlers = {
    CreateMultipartUploadCommand: async ({ Bucket, Key, ContentType }) => {
      const id = `upload-${++counter}`
      uploads.set(id, { bucket: Bucket, key: Key, contentType: ContentType, parts: new Map() })
      return { UploadId: id }
    },
    ListPartsCommand: async ({ UploadId, PartNumberMarker = 0 }) => {
      const upload = uploads.get(UploadId)
      if (!upload) throw failure('NoSuchUpload', 404)
      const all = [...upload.parts.entries()].sort((a, b) => a[0] - b[0]).filter(([n]) => n > Number(PartNumberMarker))
      const page = all.slice(0, pageSize)
      const truncated = all.length > page.length
      return {
        Parts: page.map(([PartNumber, part]) => ({ PartNumber, Size: part.size, ETag: quoted(part.etag) })),
        IsTruncated: truncated,
        NextPartNumberMarker: truncated ? String(page.at(-1)[0]) : undefined,
      }
    },
    UploadPartCopyCommand: async ({ Bucket, Key, UploadId, PartNumber, CopySource, CopySourceRange, CopySourceIfMatch }) => {
      const upload = uploads.get(UploadId)
      if (!upload || upload.bucket !== Bucket || upload.key !== Key) throw failure('NoSuchUpload', 404)
      if (PartNumber < 1 || PartNumber > 10000) throw failure('InvalidArgument', 400)
      inFlight += 1
      stats.maxInFlight = Math.max(stats.maxInFlight, inFlight)
      onCopyPart?.(PartNumber)
      await tick()
      // S3 wants the source URL-encoded.
      const source = objects.get(decodeURIComponent(CopySource))
      if (!source) {
        inFlight -= 1
        throw failure('NoSuchKey', 404)
      }
      if (CopySourceIfMatch && quoted(source.etag) !== CopySourceIfMatch) {
        inFlight -= 1
        throw failure('PreconditionFailed', 412)
      }
      let size = source.size
      if (CopySourceRange) {
        if (source.size <= 5 * MiB) throw failure('InvalidRequest', 400)
        const [from, to] = CopySourceRange.replace('bytes=', '').split('-').map(Number)
        size = to - from + 1
      }
      if (size > 5 * 1024 * MiB) throw failure('InvalidRequest', 400)
      upload.parts.set(PartNumber, { size, etag: md5(`${CopySource}:${CopySourceRange}`).digest('hex') })
      stats.copied += 1
      inFlight -= 1
      return { CopyPartResult: { ETag: quoted(upload.parts.get(PartNumber).etag) } }
    },
    CompleteMultipartUploadCommand: async ({ Bucket, Key, UploadId, MultipartUpload, IfNoneMatch, IfMatch }) => {
      const upload = uploads.get(UploadId)
      if (!upload) throw failure('NoSuchUpload', 404)
      if (IfNoneMatch === '*' && objects.has(at(Bucket, Key))) throw failure('PreconditionFailed', 412)
      if (IfMatch) {
        const current = objects.get(at(Bucket, Key))
        if (!current) throw failure('NoSuchKey', 404)
        if (quoted(current.etag) !== IfMatch) throw failure('PreconditionFailed', 412)
      }
      const parts = MultipartUpload.Parts
      let size = 0
      const joined = []
      parts.forEach((part, index) => {
        const known = upload.parts.get(part.PartNumber)
        if (!known || quoted(known.etag) !== part.ETag) throw failure('InvalidPart', 400)
        if (index < parts.length - 1 && known.size < 5 * MiB) throw failure('EntityTooSmall', 400)
        size += known.size
        joined.push(Buffer.from(known.etag, 'hex'))
      })
      const etag = `${md5(Buffer.concat(joined)).digest('hex')}-${parts.length}`
      objects.set(at(Bucket, Key), { size, etag, contentType: upload.contentType, bytes: contents.get(at(Bucket, Key)) })
      uploads.delete(UploadId)
      return { ETag: quoted(etag) }
    },
    AbortMultipartUploadCommand: async ({ UploadId }) => {
      if (!uploads.delete(UploadId)) throw failure('NoSuchUpload', 404)
      return {}
    },
    HeadObjectCommand: async ({ Bucket, Key }) => {
      const object = objects.get(at(Bucket, Key))
      if (!object) throw failure('NotFound', 404)
      return { ContentLength: object.size, ETag: quoted(object.etag) }
    },
    GetObjectCommand: async ({ Bucket, Key, Range }) => {
      const object = objects.get(at(Bucket, Key))
      if (!object) throw failure('NoSuchKey', 404)
      const [from, to] = Range ? Range.replace('bytes=', '').split('-').map(Number) : [0, object.size - 1]
      const bytes = (object.bytes ?? Buffer.alloc(object.size)).subarray(from, to + 1)
      return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } }
    },
    DeleteObjectCommand: async ({ Bucket, Key, IfMatch }) => {
      const object = objects.get(at(Bucket, Key))
      if (IfMatch && !object) throw failure('NoSuchKey', 404)
      if (IfMatch && quoted(object.etag) !== IfMatch) throw failure('PreconditionFailed', 412)
      objects.delete(at(Bucket, Key))
      return {}
    },
    DeleteObjectsCommand: async ({ Bucket, Delete }) => {
      for (const { Key } of Delete.Objects) objects.delete(at(Bucket, Key))
      return {}
    },
    ListObjectsV2Command: async ({ Bucket, Prefix = '', ContinuationToken }) => {
      const keys = [...objects.keys()]
        .filter((k) => k.startsWith(`${Bucket}/${Prefix}`))
        .sort()
        .map((k) => k.slice(Bucket.length + 1))
      const start = ContinuationToken ? Number(ContinuationToken) : 0
      const page = keys.slice(start, start + pageSize)
      const more = start + page.length < keys.length
      return {
        Contents: page.map((Key) => {
          const object = objects.get(at(Bucket, Key))
          return { Key, Size: object.size, ETag: quoted(object.etag) }
        }),
        NextContinuationToken: more ? String(start + page.length) : undefined,
      }
    },
  }

  return {
    objects,
    uploads,
    calls,
    stats,
    // Test helpers.
    put: (bucket, key, bytes, size = bytes.length) => {
      objects.set(at(bucket, key), { size, etag: md5(bytes).digest('hex'), bytes: Buffer.from(bytes) })
    },
    putSized: (bucket, key, size, etag = md5(`${bucket}/${key}`).digest('hex')) => {
      objects.set(at(bucket, key), { size, etag })
    },
    // Content that a finished upload will have.
    willContain: (bucket, key, bytes) => contents.set(at(bucket, key), Buffer.from(bytes)),
    // What the browser does with a pre-signed link.
    sendPart: (uploadId, number, size) => {
      uploads.get(uploadId).parts.set(number, { size, etag: md5(`${uploadId}:${number}:${size}`).digest('hex') })
    },
    send: async (command) => {
      const name = command.constructor.name
      calls.push({ name, input: command.input })
      const handler = handlers[name]
      if (!handler) throw new Error(`fake S3 does not handle ${name}`)
      return handler(command.input)
    },
  }
}

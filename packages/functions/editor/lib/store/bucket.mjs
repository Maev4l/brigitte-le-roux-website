import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3'

export const preconditionError = () => Object.assign(new Error('precondition failed'), { code: 'precondition' })

export const busyError = () => Object.assign(new Error('busy'), { code: 'busy' })

const MAX_ATTEMPTS = 5

// Runs a read-modify-write again when a conditional write loses to another writer.
export const retryOnConflict = async (attempt) => {
  for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
    try {
      return await attempt()
    } catch (error) {
      if (error.code !== 'precondition') throw error
    }
  }
  throw busyError()
}

// Writes only over the version that was read, or only when nothing exists yet.
export const writeCondition = (found) => (found ? { ifMatch: found.etag } : { ifNoneMatch: '*' })

export const isPreconditionFailure = (error) =>
  error?.name === 'PreconditionFailed' ||
  error?.name === 'ConditionalRequestConflict' ||
  [409, 412].includes(error?.$metadata?.httpStatusCode)

export const makeBucket = ({ client, name }) => ({
  getJson: async (key) => {
    try {
      const out = await client.send(new GetObjectCommand({ Bucket: name, Key: key }))
      return { value: JSON.parse(await out.Body.transformToString()), etag: out.ETag }
    } catch (error) {
      if (error?.name === 'NoSuchKey') return null
      throw error
    }
  },

  // Conditions make every write safe against a concurrent writer.
  putJson: async (key, value, { ifMatch, ifNoneMatch } = {}) => {
    try {
      const out = await client.send(
        new PutObjectCommand({
          Bucket: name,
          Key: key,
          Body: JSON.stringify(value),
          ContentType: 'application/json',
          ...(ifMatch && { IfMatch: ifMatch }),
          ...(ifNoneMatch && { IfNoneMatch: ifNoneMatch }),
        }),
      )
      return { etag: out.ETag }
    } catch (error) {
      if (isPreconditionFailure(error)) throw preconditionError()
      // S3 answers If-Match on a deleted object with 404, which is the same lost race.
      if (ifMatch && (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404)) throw preconditionError()
      throw error
    }
  },

  remove: async (keys) => {
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000)
      const out = await client.send(
        new DeleteObjectsCommand({ Bucket: name, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
      )
      // S3 answers 200 and lists the failures; report counts and codes only.
      if (out?.Errors?.length) {
        const codes = [...new Set(out.Errors.map((e) => e.Code ?? 'unknown'))].join(', ')
        throw new Error(`S3 could not delete ${out.Errors.length} object(s): ${codes}`)
      }
    }
  },

  list: async (prefix) => {
    const found = []
    let token
    do {
      const out = await client.send(
        new ListObjectsV2Command({ Bucket: name, Prefix: prefix, ContinuationToken: token }),
      )
      for (const item of out.Contents ?? []) found.push({ key: item.Key, lastModified: item.LastModified })
      token = out.NextContinuationToken
    } while (token)
    return found
  },
})

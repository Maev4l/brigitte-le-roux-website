import { preconditionError } from '../../lib/store/bucket.mjs'

// In-memory stand-in for makeBucket. Enforces If-Match / If-None-Match like S3.
export const makeFakeBucket = ({ now = () => new Date() } = {}) => {
  const objects = new Map()
  let counter = 0
  // Yield like a network call, so concurrent callers really interleave.
  const tick = () => new Promise((resolve) => setImmediate(resolve))

  return {
    objects,
    // Test helper: place an object with a chosen age.
    seed: (key, value, lastModified = now()) => {
      objects.set(key, { body: JSON.stringify(value), etag: `"${++counter}"`, lastModified })
    },
    getJson: async (key) => {
      await tick()
      const object = objects.get(key)
      return object ? { value: JSON.parse(object.body), etag: object.etag } : null
    },
    putJson: async (key, value, { ifMatch, ifNoneMatch } = {}) => {
      await tick()
      const existing = objects.get(key)
      if (ifNoneMatch === '*' && existing) throw preconditionError()
      if (ifMatch && (!existing || existing.etag !== ifMatch)) throw preconditionError()
      const etag = `"${++counter}"`
      objects.set(key, { body: JSON.stringify(value), etag, lastModified: now() })
      return { etag }
    },
    remove: async (keys) => {
      await tick()
      for (const key of keys) objects.delete(key)
    },
    list: async (prefix) => {
      await tick()
      return [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, { lastModified }]) => ({ key, lastModified }))
    },
  }
}

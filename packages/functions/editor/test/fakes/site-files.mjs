import { takenError } from '../../lib/files/site.mjs'

// In-memory stand-in for makeSiteFiles. Files are placed instantly and never overwritten.
export const makeFakeSiteFiles = (initial = []) => {
  const files = new Map(initial.map((file) => [file.name, { etag: 'seed', ...file }]))
  const placed = []
  const removed = []
  const abandoned = []
  return {
    files,
    placed,
    removed,
    abandoned,
    abandon: async ({ name, uploadId }) => {
      abandoned.push({ name, uploadId })
    },
    list: async () => [...files.values()].map(({ name, size, etag }) => ({ name, size, etag })),
    place: async ({ fileId, variant, name, size, progress }) => {
      const found = files.get(name)
      if (found && progress?.expected && found.etag === progress.expected) return { done: true, etag: found.etag }
      if (found) throw takenError(name)
      const etag = `${fileId}-${variant}`
      files.set(name, { name, size, etag })
      placed.push({ fileId, variant, name })
      return { done: true, etag }
    },
    takeOff: async ({ name, etag }) => {
      if (files.get(name)?.etag !== etag) return
      files.delete(name)
      removed.push(name)
    },
  }
}

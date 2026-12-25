import { changedError, takenError } from '../../lib/files/site.mjs'

// In-memory stand-in for makeSiteFiles. Copies are instant, and a file is only overwritten
// by a swap of the version that was asked for.
export const makeFakeSiteFiles = (initial = []) => {
  const files = new Map(initial.map((file) => [file.name, { etag: 'seed', ...file }]))
  const placed = []
  const removed = []
  const abandoned = []
  const archived = []
  const swapped = []
  const sizes = new Map()
  const list = async () => [...files.values()].map(({ name, size, etag }) => ({ name, size, etag }))
  return {
    files,
    placed,
    removed,
    abandoned,
    archived,
    swapped,
    prepare: async ({ fileId, variant, size }) => {
      const prepared = { uploadId: `prepare-${fileId}-${variant}`, parts: {}, expected: `${fileId}-${variant}` }
      sizes.set(prepared.uploadId, size)
      return { done: true, prepared }
    },
    swap: async ({ name, prepared, current }) => {
      const found = files.get(name)
      if (found?.etag === prepared.expected) return 'done'
      if ((found?.etag ?? null) !== current) return 'changed'
      if (!sizes.has(prepared.uploadId)) return 'gone'
      files.set(name, { name, size: sizes.get(prepared.uploadId), etag: prepared.expected })
      swapped.push(name)
      return 'done'
    },
    archive: async ({ name, etag }) => {
      if (files.get(name)?.etag !== etag) throw changedError(name)
      archived.push({ name, etag })
      return { done: true, key: `archives/${archived.length}/${name}` }
    },
    abandonArchive: async ({ key, uploadId }) => {
      abandoned.push({ key, uploadId })
    },
    abandon: async ({ name, uploadId }) => {
      abandoned.push({ name, uploadId })
      sizes.delete(uploadId)
    },
    list,
    find: async (name) => (await list()).find((file) => file.name === name) ?? null,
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
      if (!files.has(name)) return 'done'
      if (files.get(name).etag !== etag) return 'changed'
      files.delete(name)
      removed.push(name)
      return 'done'
    },
  }
}

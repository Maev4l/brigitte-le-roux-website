// In-memory stand-in for makeUploads, as far as publishing uses it: it only knows the private copies.
export const makeFakeUploads = ({ store }) => {
  const copies = new Map()
  const removed = []
  const deleteCopies = async (id) => {
    for (const key of copies.keys()) if (key.startsWith(`${id}/`)) copies.delete(key)
  }
  return {
    copies,
    removed,
    put: (id, variant, bytes, size = bytes.length) => copies.set(`${id}/${variant}`, { size, bytes: new Uint8Array(Buffer.from(bytes)) }),
    inspect: async (id, variant) => copies.get(`${id}/${variant}`) ?? null,
    viewLink: async (id, variant) => `https://private/files/${id}/${variant}?signed`,
    deleteCopies,
    remove: async (id) => {
      removed.push(id)
      await deleteCopies(id)
      await store.update((state) => ({ ...state, attachments: state.attachments.filter((a) => a.id !== id) }))
    },
  }
}

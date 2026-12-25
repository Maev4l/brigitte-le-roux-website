import { COPY_PART_MIN } from '../files/copy.mjs'
import { planParts } from '../files/parts.mjs'
import { omit } from './shared.mjs'

// The kinds of copies: 'place' for a new file under its name, 'prepare' for a replacement out of
// sight, 'archive' for a version that goes away. Only this module knows how they are stored.
const keyOf = (kind, name) => `${kind}/${name}`
const fromKey = (key) => {
  const at = key.indexOf('/')
  return { kind: key.slice(0, at), name: key.slice(at + 1) }
}

// What a copy of `name` has reached in this publication, if it was started.
export const progressIn = (publishing, kind, name) => publishing?.progress?.[keyOf(kind, name)]

export const withoutProgress = (publishing, kind, name) => ({
  ...publishing,
  progress: omit(publishing.progress ?? {}, keyOf(kind, name)),
})

const percentOf = (size, saved) => {
  const { parts } = planParts(size, COPY_PART_MIN)
  return Math.min(100, Math.floor((Object.keys(saved.parts ?? {}).length / parts) * 100))
}

// The long copies of the publication being made. What they reach is stored with it, so that
// another request can go on from there.
export const makeCopies = ({ store, siteFiles }) => {
  const patch = (change) =>
    store.update((state) => ({ ...state, publishing: state.publishing && change(state.publishing) }))
  const progressOf = async (kind, name) => progressIn((await store.read()).publishing, kind, name)
  const saveProgress = (kind, name, saved) =>
    patch((p) => ({ ...p, progress: { ...p.progress, [keyOf(kind, name)]: saved } }))
  const dropProgress = (kind, name) => patch((p) => withoutProgress(p, kind, name))

  const saver = (kind, { name, size }, onEvent) => async (saved) => {
    await saveProgress(kind, name, saved)
    onEvent('placing', { name, percent: percentOf(size, saved) })
  }

  // The outcome of `siteFiles.place`. The caller drops the progress in the write that records the file.
  const place = async (item, { onEvent, deadline }) =>
    siteFiles.place({
      ...item,
      deadline,
      progress: await progressOf('place', item.name),
      save: saver('place', item, onEvent),
    })

  // False when the deadline came first. A version already in the archive is not copied again.
  // Its progress is kept but not said: the page words 'placing' as putting a file online.
  const archive = async ({ name, etag, size }, { deadline }) => {
    if ((await store.read()).publishing?.archived?.[name]?.etag === etag) return true
    const out = await siteFiles.archive({
      name,
      etag,
      size,
      deadline,
      progress: await progressOf('archive', name),
      save: (saved) => saveProgress('archive', name, saved),
    })
    if (!out.done) return false
    await patch((p) => ({
      ...withoutProgress(p, 'archive', name),
      archived: { ...p.archived, [name]: { etag, key: out.key } },
    }))
    return true
  }

  // The prepared copy of a replacement, or null when the deadline came first.
  const prepare = async (item, { onEvent, deadline }) => {
    const { name } = item
    const saved = await progressOf('prepare', name)
    // Set once every part is there.
    if (saved?.expected) return saved
    const out = await siteFiles.prepare({ ...item, deadline, progress: saved, save: saver('prepare', item, onEvent) })
    if (!out.done) return null
    const prepared = { ...(await progressOf('prepare', name)), ...out.prepared }
    await saveProgress('prepare', name, prepared)
    return prepared
  }

  // Gives up unfinished copies; their parts would otherwise stay in the buckets. Returns the
  // progress of those that `keep(kind, name)` says the next attempt goes on with.
  const abandon = async (publishing, keep = () => false) => {
    const kept = {}
    for (const [key, saved] of Object.entries(publishing?.progress ?? {})) {
      const { kind, name } = fromKey(key)
      if (keep(kind, name)) kept[key] = saved
      else if (!saved?.uploadId) continue
      else if (kind === 'archive') await siteFiles.abandonArchive({ key: saved.key, uploadId: saved.uploadId })
      // The two other kinds are both copies to the site.
      else await siteFiles.abandon({ name, uploadId: saved.uploadId })
    }
    return kept
  }

  return { patch, progressOf, dropProgress, place, archive, prepare, abandon }
}

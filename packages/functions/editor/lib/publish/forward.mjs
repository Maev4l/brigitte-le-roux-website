import { makeCopies } from './copies.mjs'
import { PublishFailed } from './shared.mjs'

// How often a file is tried when it keeps changing, or its prepared copy keeps vanishing.
const ROUNDS = 3

// What a publication that is online has still to do: a file is done once its cached copies are cleared.
export const leftOf = ({ replace = [], remove = [], cleared = [] }) => {
  const left = ({ name }) => !cleared.includes(name)
  return { replace: replace.filter(left), remove: remove.filter(left) }
}

// Online, with files still to replace or delete. With none left, it is published.
export const isUnfinished = ({ publishing }) => {
  if (!publishing?.online) return false
  const { replace, remove } = leftOf(publishing)
  return replace.length > 0 || remove.length > 0
}

// A publication as the list keeps it, once its pages are online.
const withEntry = (publications, { id, count, pageCount, after, online }) =>
  publications.some((other) => other.id === id)
    ? publications
    : [...publications, { id, count, pageCount, at: online.at, after, sha: online.sha }]

// The publications made, oldest first. One that is online with no file left is published, even
// before the write that adds it to the stored list: the page and the deployment check must agree on
// it. A conversation may have been stored without the list.
export const publicationsOf = (state) => {
  const { publications = [], publishing } = state
  if (!publishing?.online || isUnfinished(state)) return publications
  return withEntry(publications, publishing)
}

// The part of a publication that comes once its pages are online. It can only go forward, and
// doing it again has the same result.
export const makeForward = ({ store, siteFiles, cache, uploads }) => {
  const copies = makeCopies({ store, siteFiles })

  // The version that goes away is in the archive first: 'done', 'changed' when it is no longer the
  // one on the site, or 'continue' when the deadline came first.
  const archiveOne = async (file, context) => {
    try {
      return (await copies.archive(file, context)) ? 'done' : 'continue'
    } catch (error) {
      if (error?.code !== 'changed') throw error
      return 'changed'
    }
  }

  const replaceOne = async (item, context) => {
    const { name } = item
    for (let round = 0; round < ROUNDS; round += 1) {
      const found = await siteFiles.find(name)
      // The new file may be there already, when the answer to the swap was lost: nothing to archive.
      if (found && found.etag !== (await copies.progressOf('prepare', name))?.expected) {
        const archived = await archiveOne(found, context)
        if (archived === 'continue') return 'continue'
        if (archived === 'changed') continue
      }
      const prepared = await copies.prepare(item, context)
      if (!prepared) return 'continue'
      const outcome = await siteFiles.swap({ name, prepared, current: found?.etag ?? null })
      if (outcome === 'done') return 'done'
      if (outcome === 'gone') await copies.dropProgress('prepare', name)
    }
    throw new Error(`${name} could not be replaced`)
  }

  const removeOne = async ({ name }, context) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const found = await siteFiles.find(name)
      if (!found) return 'done'
      const archived = await archiveOne(found, context)
      if (archived === 'continue') return 'continue'
      if (archived === 'done' && (await siteFiles.takeOff({ name, etag: found.etag })) === 'done') return 'done'
    }
    throw new Error(`${name} could not be deleted`)
  }

  // The publication is complete: it joins the list, and its private copies are no longer needed.
  const close = async () => {
    const { publishing } = await store.read()
    const { place = [], replace = [] } = publishing
    await store.update((state) => ({
      ...state,
      publications: withEntry(state.publications ?? [], publishing),
      publishing: null,
      showPublished: true,
      publishFailed: false,
      notice: null,
    }))
    // The site has its own copy now. What cannot be deleted here, the daily clean-up deletes later.
    for (const { fileId } of [...place, ...replace]) await uploads.deleteCopies(fileId).catch(() => {})
  }

  const run = async ({ onEvent = () => {}, deadline } = {}) => {
    const context = { onEvent, deadline }
    const { replace, remove } = leftOf((await store.read()).publishing)
    let continued = false
    let failure = null

    // Every file is tried, so that one failure does not hold back the others.
    for (const [items, act] of [[replace, replaceOne], [remove, removeOne]]) {
      for (const item of items) {
        try {
          if ((await store.read()).publishing.swapped?.includes(item.name)) continue
          if ((await act(item, context)) === 'continue') continued = true
          else await copies.patch((p) => ({ ...p, swapped: [...(p.swapped ?? []), item.name] }))
        } catch (error) {
          failure = error
        }
      }
    }

    const { swapped = [], cleared = [] } = (await store.read()).publishing
    const inPlace = swapped.filter((name) => !cleared.includes(name))
    if (inPlace.length) {
      try {
        await cache.clear(inPlace)
        await copies.patch((p) => ({ ...p, cleared: [...(p.cleared ?? []), ...inPlace] }))
      } catch (error) {
        failure = error
      }
    }

    if (continued) return 'continue'
    if (failure) throw new PublishFailed(`the publication is not finished: ${failure.message}`)
    await close()
    return 'done'
  }

  return { run }
}

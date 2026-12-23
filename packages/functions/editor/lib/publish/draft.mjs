import { replay } from '../draft/replay.mjs'
import { sourceOf } from '../draft/operations.mjs'
import { isPicture, typeOf } from '../files/types.mjs'
import { describeChanges } from '../panel/changes.mjs'
import { dataNamesIn, privatePhotoUrls, versionOf } from './shared.mjs'

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Makes the links in the operations follow a file that got a new name.
export const renameLinks = (value, from, to) => {
  if (typeof value === 'string') {
    const pattern = new RegExp(`(/data/)(?:${escape(from)}|${escape(encodeURIComponent(from))})(?![\\w%-]|\\.\\w)`, 'g')
    return value.replace(pattern, (_, prefix) => `${prefix}${encodeURIComponent(to)}`)
  }
  if (Array.isArray(value)) return value.map((item) => renameLinks(item, from, to))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renameLinks(item, from, to)]))
  }
  return value
}

// Above this, the list of changes would wait for a long download.
const PREVIEW_LIMIT = 10 * 1024 * 1024

const lost = (failed) =>
  `Ces changements ne s'appliquent plus au site tel qu'il est maintenant et ont été retirés : ${failed
    .map(({ operation }) => operation.summary)
    .join(' ; ')}`

export const makeDraft = ({ store, repository, siteFiles, uploads, newId, siteOrigin = null }) => {
  const dropFailed = async (failed) => {
    const ids = new Set(failed.map(({ operation }) => operation.id))
    await store.update((state) => {
      const kept = state.operations.filter(({ id }) => !ids.has(id))
      if (kept.length === state.operations.length) return state
      const message = { id: newId(), from: 'assistant', text: lost(failed), files: [], failed: false }
      return { ...state, operations: kept, messages: [...state.messages, message] }
    })
  }

  // Kept apart from the files to place, which are stored: a signed link does not last.
  const withPreview = async (item) =>
    item.ready && item.variant === 'original' && isPicture(item.name) && item.size <= PREVIEW_LIMIT
      ? { ...item, pictureUrl: await uploads.viewLink(item.fileId, item.variant) }
      : item

  const currentDraft = async () => {
    const head = await repository.head()
    const snapshot = await repository.snapshot(head)
    const state = await store.read()
    const site = await siteFiles.list()
    const context = {
      siteFiles: new Set(site.map(({ name }) => name)),
      attachments: new Map(state.attachments.map((a) => [a.id, { name: a.name, photoSize: a.photoSize ?? null }])),
    }
    const { files, failed } = replay(snapshot, state.operations, context)
    if (failed.length) await dropFailed(failed)

    const failedIds = new Set(failed.map(({ operation }) => operation.id))
    const operations = state.operations.filter(({ id }) => !failedIds.has(id))
    const photoIds = new Set(operations.filter(({ action }) => action === 'set_photo').map(({ args }) => args.fileId))

    const linked = new Set()
    for (const [path, source] of files) for (const name of dataNamesIn(source, path)) linked.add(name)
    const place = state.attachments
      .filter((a) => linked.has(a.name))
      .map((a) => {
        const photo = photoIds.has(a.id)
        return {
          fileId: a.id,
          variant: photo ? 'photo.jpg' : 'original',
          name: a.name,
          size: photo ? a.photoSize : a.size,
          contentType: photo ? 'image/jpeg' : typeOf(a.name)?.contentType ?? 'application/octet-stream',
          ready: a.status === 'ready',
        }
      })

    const before = new Map([...files.keys()].map((path) => [path, sourceOf(snapshot.files.get(path))]))
    const photoUrls = await privatePhotoUrls(place, uploads)
    const addedFiles = await Promise.all(place.map(withPreview))
    const changes = describeChanges({ before, after: files, addedFiles, photoUrls, siteOrigin })
    return {
      head,
      snapshot,
      operations,
      files,
      place,
      failed: failed.map(({ operation }) => ({ id: operation.id, summary: operation.summary })),
      changes,
      version: versionOf({ files, place, takeOff: [] }),
    }
  }

  return { currentDraft }
}

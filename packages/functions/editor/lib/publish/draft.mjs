import { attachmentsFor } from '../draft/attached.mjs'
import { replay } from '../draft/replay.mjs'
import { contentOf, fileStatesOf, portraitName, sourcesOf } from '../draft/operations.mjs'
import { isPicture, typeOf } from '../files/types.mjs'
import { dataNamesIn, usesOf } from '../draft/uses.mjs'
import { describeChanges } from '../panel/changes.mjs'
import { pageNames } from '../panel/labels.mjs'
import { versionOf } from './shared.mjs'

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

  // Both pictures of a replacement, whatever their size: it cannot be taken back, so the user must see them.
  const describedReplacement = async ({ name, size, current, fileId, variant, ready }, uses) => ({
    name,
    size,
    current,
    pages: pageNames(uses.get(name)),
    ...(ready && isPicture(name) && {
      pictures: {
        before: `${siteOrigin ?? ''}/data/${encodeURIComponent(name)}`,
        after: await uploads.viewLink(fileId, variant),
      },
    }),
  })

  const currentDraft = async () => {
    const head = await repository.head()
    const snapshot = await repository.snapshot(head)
    const state = await store.read()
    const site = await siteFiles.list()
    const context = {
      siteFiles: new Set(site.map(({ name }) => name)),
      attachments: attachmentsFor(state.attachments),
    }
    const { files, failed } = replay(snapshot, state.operations, context)
    if (failed.length) await dropFailed(failed)

    const failedIds = new Set(failed.map(({ operation }) => operation.id))
    const operations = state.operations.filter(({ id }) => !failedIds.has(id))
    const photoIds = new Set(operations.filter(({ action }) => action === 'set_photo').map(({ args }) => args.fileId))
    const { replaced, deleted } = fileStatesOf(operations)

    const before = sourcesOf(snapshot.files)
    const drafted = contentOf({ snapshot, files })
    const portrait = portraitName(drafted)

    // How an attached file goes to the site under `name`: the home page takes the reduced photo.
    const copyOf = (a, name, reduced) => ({
      fileId: a.id,
      variant: reduced ? 'photo.jpg' : 'original',
      name,
      size: reduced ? a.photoSize : a.size,
      contentType: reduced ? 'image/jpeg' : typeOf(name)?.contentType ?? 'application/octet-stream',
      ready: a.status === 'ready',
    })

    const linked = new Set()
    for (const [path, source] of files) for (const name of dataNamesIn(source, path)) linked.add(name)
    // A file that replaces another goes under the name of that one, never as a new file.
    const replacing = new Set(replaced.values())
    const place = state.attachments
      .filter((a) => linked.has(a.name) && !replacing.has(a.id))
      .map((a) => copyOf(a, a.name, photoIds.has(a.id)))

    // From the listing made just now, so that a file changed on the site gives another version.
    const onSite = new Map(site.map((file) => [file.name, file]))
    const replace = [...replaced].map(([name, fileId]) => {
      const attachment = state.attachments.find(({ id }) => id === fileId)
      const { etag, size } = onSite.get(name)
      return { ...copyOf(attachment, name, photoIds.has(fileId) || portrait === name), current: { etag, size } }
    })
    const remove = [...deleted].map((name) => {
      const { etag, size } = onSite.get(name)
      return { name, etag, size }
    })

    // A new home page photo is not on the site: the panel shows the private copy.
    const photos = [...place, ...replace].filter(({ variant }) => variant === 'photo.jpg')
    const photo = photos.find(({ name }) => name === portrait) ?? photos[0]
    const photoUrls = photo ? { after: await uploads.viewLink(photo.fileId, photo.variant) } : {}

    const uses = replace.length ? usesOf(drafted) : new Map()
    const changes = describeChanges({
      before,
      after: files,
      addedFiles: await Promise.all(place.map(withPreview)),
      replacedFiles: await Promise.all(replace.map((item) => describedReplacement(item, uses))),
      deletedFiles: remove,
      photoUrls,
      siteOrigin,
    })
    return {
      head,
      snapshot,
      operations,
      files,
      place,
      replace,
      remove,
      failed: failed.map(({ operation }) => ({ id: operation.id, summary: operation.summary })),
      changes,
      version: versionOf({ files, place, replace, remove }),
    }
  }

  // What a publication that is online has still to do with files of the site.
  const describeLeft = async ({ replace, remove }) =>
    describeChanges({
      before: new Map(),
      after: new Map(),
      replacedFiles: await Promise.all(replace.map((item) => describedReplacement(item, new Map()))),
      deletedFiles: remove,
      unfinished: true,
      siteOrigin,
    })

  return { currentDraft, describeLeft }
}

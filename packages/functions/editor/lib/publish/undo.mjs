import { sourceOf } from '../draft/operations.mjs'
import { describeChanges } from '../panel/changes.mjs'
import { DRAFT_FIRST, PUBLICATION_KEY, dataNamesIn, nameTaken, refused, versionOf } from './shared.mjs'

const CHANGED_SINCE = "Cette publication ne peut plus être annulée : les mêmes pages ont été modifiées depuis."

// What undoing the last publication would do, or a refusal with the reason.
export const makeUndoPlan = ({ store, bucket, repository, siteFiles, uploads, siteOrigin = null }) => {
  const last = async () => (await bucket.getJson(PUBLICATION_KEY))?.value ?? null

  const plan = async () => {
    const publication = await last()
    if (!publication) throw refused("Il n'y a aucune publication à annuler.")
    if ((await store.read()).operations.length > 0) throw refused(DRAFT_FIRST)

    const head = await repository.head()
    const snapshot = await repository.snapshot(head)
    const paths = publication.files.map(({ path }) => path)
    for (const { path, after } of publication.files) {
      if (snapshot.files.get(path)?.blob !== after) throw refused(CHANGED_SINCE)
    }
    const earlier = await repository.readAt(publication.parent, paths)
    const files = new Map()
    for (const { path, before } of publication.files) {
      if (earlier.get(path)?.blob !== before) throw refused(CHANGED_SINCE)
      files.set(path, earlier.get(path).source)
    }

    // An undo of an undo puts files back, so their private copies must still be there.
    const onSite = new Set((await siteFiles.list()).map(({ name }) => name.toLowerCase()))
    for (const file of publication.removed) {
      const copy = await uploads.inspect(file.fileId, file.variant)
      if (!copy || copy.size !== file.size) {
        throw refused(`Cette publication ne peut plus être annulée : la copie du fichier « ${file.name} » n'est plus conservée.`)
      }
      if (onSite.has(file.name.toLowerCase())) {
        throw refused(nameTaken(file.name))
      }
    }

    const content = new Map([...snapshot.files].map(([path, file]) => [path, sourceOf(file)]))
    for (const [path, source] of files) content.set(path, source)
    const stillLinked = new Set()
    for (const [path, source] of content) for (const name of dataNamesIn(source, path)) stillLinked.add(name)
    const takeOff = publication.added.filter(({ name }) => !stillLinked.has(name))
    const place = publication.removed.map((file) => ({ ...file, ready: true }))

    const before = new Map([...files.keys()].map((path) => [path, sourceOf(snapshot.files.get(path))]))
    const changes = describeChanges({ before, after: files, addedFiles: place, removedFiles: takeOff, siteOrigin })
    return {
      head,
      snapshot,
      publication,
      files,
      place,
      takeOff,
      changes,
      version: versionOf({ files, place, takeOff }),
    }
  }

  return { plan, last }
}

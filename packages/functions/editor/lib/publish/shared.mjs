import { createHash } from 'node:crypto'

export const DEADLINE_MS = 12 * 60_000
export const BUSY = 'Mise en ligne en cours…'

export class PublishFailed extends Error {
  constructor(message) {
    super(message)
    this.name = 'PublishFailed'
    this.code = 'publish'
  }
}

export const omit = (object, key) => Object.fromEntries(Object.entries(object).filter(([name]) => name !== key))

export const refused = (reason) => Object.assign(new Error(reason), { code: 'refused', reason })

// The Git identifier of a file, to tell which version of it a commit holds.
export const blobOf = (source) => {
  const bytes = Buffer.from(source, 'utf8')
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// What the panel shows, in full: the new text of each file and the files that come or go.
// The commit it is made on is left out, so a change elsewhere does not alter it.
// A file to replace or delete counts with its version on the site: the user agreed to lose that one.
export const versionOf = ({ files, place, replace, remove }) => {
  const sorted = (rows) => rows.sort((a, b) => byText(a.join(), b.join()))
  return createHash('sha256')
    .update(
      JSON.stringify({
        files: [...files].sort(([a], [b]) => byText(a, b)),
        place: sorted(place.map(({ fileId, variant, name }) => [fileId, variant, name])),
        replace: sorted(replace.map(({ fileId, variant, name, current }) => [fileId, variant, name, current.etag])),
        remove: sorted(remove.map(({ name, etag }) => [name, etag])),
      }),
    )
    .digest('hex')
}

const MAX_HEADLINE = 72

export const summaryOf = ({ titles }) => {
  const named = `content: mise à jour (${titles.join(', ')})`
  if (titles.length > 0 && named.length <= MAX_HEADLINE) return named
  if (titles.length === 1) return "content: mise à jour d'une partie du site"
  return `content: mise à jour de ${titles.length} parties du site`
}

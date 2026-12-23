import { createHash } from 'node:crypto'
import { linksIn } from '../draft/links.mjs'

export const DEADLINE_MS = 12 * 60_000
export const PUBLICATION_KEY = 'publication.json'
export const publicationKey = (id) => `publications/${id}.json`
// By the kind that gets recorded, so that a restore is never called an undo while it runs.
export const BUSY = { publish: 'Mise en ligne en cours…', undo: 'Annulation en cours…', restore: 'Rétablissement en cours…' }
export const DRAFT_FIRST = "Publiez ou abandonnez d'abord les changements en cours."

export class PublishFailed extends Error {
  constructor(message) {
    super(message)
    this.name = 'PublishFailed'
    this.code = 'publish'
  }
}

// `kind` is what gets recorded: undoing an undo is a restore, and the user is told so in those words.
export const cannot = (kind) => `Cette publication ne peut plus être ${kind === 'restore' ? 'rétablie' : 'annulée'}`

export const nameTaken = (name, kind) => `${cannot(kind)} : un fichier « ${name} » existe maintenant sur le site.`

// Names that a publication or an undo placed or took off. The site's cache and visitors'
// browsers may still serve the old file under such a name, so a new file never takes it.
export const namesOnceOnSite = async (bucket) => {
  const names = []
  for (const { key } of await bucket.list('publications/')) {
    const record = (await bucket.getJson(key))?.value
    for (const { name } of [...(record?.added ?? []), ...(record?.removed ?? [])]) names.push(name)
  }
  return names
}

export const refused = (reason) => Object.assign(new Error(reason), { code: 'refused', reason })

// The Git identifier of a file, to tell which version of it a commit holds.
export const blobOf = (source) => {
  const bytes = Buffer.from(source, 'utf8')
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// What the panel shows, in full: the new text of each file and the files that come or go.
// The commit it is made on is left out, so a change elsewhere does not alter it.
export const versionOf = ({ files, place, takeOff }) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        files: [...files].sort(([a], [b]) => byText(a, b)),
        place: place.map(({ fileId, variant, name }) => [fileId, variant, name]).sort((a, b) => byText(a.join(), b.join())),
        takeOff: takeOff.map(({ name }) => name).sort(),
      }),
    )
    .digest('hex')

// A new or restored home page photo is not on the site: the panel shows the private copy.
export const privatePhotoUrls = async (place, uploads) => {
  const photo = place.find(({ variant }) => variant === 'photo.jpg')
  return photo ? { after: await uploads.viewLink(photo.fileId, photo.variant) } : {}
}

const SITE = 'brigitte-le-roux.com'

// Names of the files under /data/ that a file links to.
export const dataNamesIn = (source, path) => {
  const names = new Set()
  for (const href of linksIn(source, path)) {
    let target = href
    if (/^https?:\/\//i.test(href)) {
      const url = new URL(href)
      if (url.hostname !== SITE && url.hostname !== `www.${SITE}`) continue
      target = url.pathname
    }
    if (!target.startsWith('/data/')) continue
    const raw = target.slice('/data/'.length).split('#')[0].split('?')[0]
    try {
      names.add(decodeURIComponent(raw))
    } catch {
      names.add(raw)
    }
  }
  return names
}

const MAX_HEADLINE = 72

export const summaryOf = ({ kind, titles }) => {
  if (kind === 'undo') return 'content: annulation de la dernière publication'
  if (kind === 'restore') return 'content: rétablissement de la dernière publication'
  const named = `content: mise à jour (${titles.join(', ')})`
  if (titles.length > 0 && named.length <= MAX_HEADLINE) return named
  if (titles.length === 1) return "content: mise à jour d'une partie du site"
  return `content: mise à jour de ${titles.length} parties du site`
}

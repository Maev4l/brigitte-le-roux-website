import { makePublisher } from '../../lib/publish/publish.mjs'
import { makeRepository } from '../../lib/github/repository.mjs'
import { makeStateStore } from '../../lib/store/state.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'
import { makeFakeOctokit } from '../fakes/github.mjs'
import { makeFakeSiteFiles } from '../fakes/site-files.mjs'
import { makeFakeUploads } from '../fakes/uploads.mjs'
import { loadSnapshot } from './content.mjs'

export const HOME = 'packages/website/content/pages/home.fr.md'
export const CV = 'packages/website/content/pages/cv.fr.md'
export const PDF = Buffer.from('%PDF-1.7 content')

export const replace = (id, text, find = 'Bureau 731-E') => ({
  id,
  action: 'replace_text',
  args: { page: 'home', edits: [{ locale: 'fr', find, replace: text }] },
  summary: `Texte ${id}`,
})

export const linkTo = (id, name) => replace(id, `Bureau 731-E <a href="/data/${name}">rapport</a>`)

// The publisher on fakes, with the real content of the site as `main`.
export const setup = ({ site = [{ name: 'photoweb.jpg', size: 10 }] } = {}) => {
  const now = () => new Date('2026-12-21T10:00:00Z')
  const bucket = makeFakeBucket({ now })
  const store = makeStateStore({ bucket, now })
  const snapshot = loadSnapshot()
  const octokit = makeFakeOctokit({ files: Object.fromEntries([...snapshot.files].map(([path, file]) => [path, file.source])) })
  const repository = makeRepository({ octokit, repo: 'owner/repo' })
  const siteFiles = makeFakeSiteFiles(site)
  const uploads = makeFakeUploads({ store })
  let counter = 0
  const events = []
  const publisher = makePublisher({ store, bucket, repository, siteFiles, uploads, now, newId: () => `id${++counter}` })
  const onEvent = (type, data) => events.push({ type, ...data })

  const addOperations = (...operations) => store.update((state) => ({ ...state, operations: [...state.operations, ...operations] }))
  const attach = async ({ id = 'f1', name = 'rapport.pdf', bytes = PDF, size = bytes.length, status = 'ready', type = 'PDF', photoSize = null } = {}) => {
    await store.update((state) => ({
      ...state,
      attachments: [...state.attachments, { id, name, type, size, photoSize, uploadId: 'u', status }],
    }))
    uploads.put(id, 'original', bytes, size)
  }
  const publishNow = async () => publisher.publish({ version: (await publisher.currentDraft()).version, onEvent })
  const source = async (path) => (await repository.readAt(await repository.head(), [path])).get(path)?.source

  return { bucket, store, octokit, repository, siteFiles, uploads, publisher, events, onEvent, addOperations, attach, publishNow, source, original: snapshot }
}

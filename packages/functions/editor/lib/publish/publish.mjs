import { freeName } from '../files/names.mjs'
import { COPY_PART_MIN } from '../files/site.mjs'
import { planParts } from '../files/parts.mjs'
import { isJpeg, looksRight } from '../files/types.mjs'
import { makeDiscard } from './discard.mjs'
import { makeDraft, renameLinks } from './draft.mjs'
import { makeUndoPlan } from './undo.mjs'
import { makeView } from './view.mjs'
import {
  BUSY,
  DEADLINE_MS,
  PUBLICATION_KEY,
  PublishFailed,
  blobOf,
  nameTaken,
  namesOnceOnSite,
  publicationKey,
  refused,
  summaryOf,
} from './shared.mjs'

export { PublishFailed } from './shared.mjs'

const COMMIT_RETRIES = 3

const filesOf = (plan) =>
  [...plan.files].map(([path, source]) => ({ path, before: plan.snapshot.files.get(path)?.blob, after: blobOf(source) }))

const NOTHING_TO_DO = {
  publish: "Il n'y a rien à publier.",
  undo: "Il n'y a rien à annuler.",
  restore: "Il n'y a rien à rétablir.",
}

const lastMessageId = (state) => state.messages.at(-1)?.id ?? null

const omit = (object, key) => Object.fromEntries(Object.entries(object).filter(([name]) => name !== key))

// Publishing and undoing share one path: a plan of files to commit, to place and to take off.
export const makeEngine = ({ store, bucket, repository, siteFiles, uploads, now, newId, draft, undoPlan }) => {
  // `action` is what was asked, 'publish' or 'undo'; `kind` is what gets recorded, where the undo
  // of an undo is a 'restore'. An undo plan says itself which of the two it is.
  const planOf = async (action) => {
    const found = action === 'undo' ? await undoPlan.plan() : await draft.currentDraft()
    const counted = { ...found, parent: found.head, count: found.changes.count, pageCount: found.changes.pages.length }
    if (action === 'undo') return { ...counted, titles: [] }
    return { ...counted, kind: 'publish', takeOff: [], titles: found.changes.pages.map(({ title }) => title) }
  }

  const markUpdated = (version) => store.update((state) => ({ ...state, notice: { kind: 'updated', version } }))

  const takeOffPlaced = async () => {
    const left = []
    for (const file of (await store.read()).placed) {
      try {
        await siteFiles.takeOff({ name: file.name, etag: file.etag })
      } catch {
        left.push(file)
      }
    }
    await store.update((state) => ({ ...state, placed: left }))
    return left.length === 0
  }

  const verify = async (action, plan) => {
    const attached = new Map((await store.read()).attachments.map((a) => [a.id, a]))
    for (const item of plan.place) {
      const ready = action === 'undo' || (attached.get(item.fileId)?.status === 'ready' && item.ready)
      const copy = ready ? await uploads.inspect(item.fileId, item.variant) : null
      const sound =
        copy && copy.size === item.size && (item.variant === 'original' ? looksRight(item.name, copy.bytes) : isJpeg(copy.bytes))
      if (!sound) {
        throw new PublishFailed(`${item.name} did not arrive complete or does not match its type`)
      }
    }
  }

  // A name taken on the site since the file was attached: it gets a free one and the links follow.
  const renameTaken = async (names) => {
    const site = (await siteFiles.list()).map(({ name }) => name)
    const former = await namesOnceOnSite(bucket)
    await store.update((state) => {
      let { operations, attachments } = state
      for (const taken of names) {
        const attachment = attachments.find((a) => a.name === taken)
        if (!attachment) continue
        const others = attachments.filter((a) => a !== attachment).map((a) => a.name)
        const chosen = freeName(taken, [...site, ...former, ...others])
        operations = renameLinks(operations, taken, chosen).map((operation) =>
          operation.action === 'set_photo' && operation.args?.fileId === attachment.id && operation.args.name !== undefined
            ? { ...operation, args: { ...operation.args, name: chosen } }
            : operation,
        )
        attachments = attachments.map((a) => (a === attachment ? { ...a, name: chosen } : a))
      }
      return { ...state, operations, attachments }
    })
  }

  // A name is ours when it was placed, or when its copy completed just before a crash (the saved ETag matches).
  const collisions = async (plan) => {
    const { placed, publishing } = await store.read()
    const ours = new Set(placed.map(({ name }) => name.toLowerCase()))
    const site = new Map((await siteFiles.list()).map(({ name, etag }) => [name.toLowerCase(), etag]))
    return plan.place
      .filter((item) => {
        const name = item.name.toLowerCase()
        if (!site.has(name) || ours.has(name)) return false
        const expected = publishing?.progress?.[keyOf(item)]?.expected
        return !(expected && expected === site.get(name))
      })
      .map(({ name }) => name)
  }

  const finish = async (intent, sha) => {
    const state = await store.read()
    const existing = (await bucket.getJson(publicationKey(intent.id)))?.value
    const withEtag = (items) =>
      items.map((item) => ({ ...item, etag: state.placed.find(({ name }) => name === item.name)?.etag ?? item.etag }))
    const publication = existing ?? {
      id: intent.id,
      kind: intent.kind,
      sha,
      parent: intent.parent,
      at: now().toISOString(),
      files: intent.files,
      added: withEtag(intent.place).map((item) => omit(item, 'ready')),
      removed: intent.takeOff,
      count: intent.count,
      pageCount: intent.pageCount,
    }
    await bucket.putJson(publicationKey(intent.id), publication)
    await bucket.putJson(PUBLICATION_KEY, publication)
    for (const file of intent.takeOff) await siteFiles.takeOff({ name: file.name, etag: file.etag })

    const published = new Set(intent.kind === 'publish' ? intent.place.map(({ fileId }) => fileId) : [])
    // In the same write as the emptied draft, so the page never sees one without the other.
    const traced = (current) => {
      const publications = current.publications ?? []
      if (publications.some(({ id }) => id === publication.id)) return publications
      const { id, kind, count, pageCount = null, at } = publication
      // An intent stored without `after` can only be placed at the end.
      const after = intent.after === undefined ? lastMessageId(current) : intent.after
      return [...publications, { id, kind, count, pageCount, at, after }]
    }
    await store.update((current) => ({
      ...current,
      publications: traced(current),
      operations: intent.kind === 'publish' ? [] : current.operations,
      attachments: current.attachments.filter(({ id }) => !published.has(id)),
      placed: [],
      publishing: null,
      undoPreview: false,
      showPublished: true,
      notice: null,
      publishFailed: false,
    }))
    return publication
  }

  // Finds out whether an interrupted publication did reach `main`, and finishes it if so.
  const recover = async () => {
    const { publishing } = await store.read()
    if (!publishing) return false
    const found = await repository.findPublication(publishing.id)
    if (!found) return false
    await finish(publishing, found.sha)
    return true
  }

  // Unfinished copies to the site; their parts would otherwise stay in the bucket.
  // `keep` says which ones the next attempt goes on with.
  const abandon = async (publishing, keep = () => false) => {
    const kept = {}
    for (const [key, saved] of Object.entries(publishing?.progress ?? {})) {
      const item = (publishing.place ?? []).find((candidate) => keyOf(candidate) === key)
      if (item && keep(key, item)) kept[key] = saved
      else if (item && saved?.uploadId) await siteFiles.abandon({ name: item.name, uploadId: saved.uploadId })
    }
    return kept
  }

  const abandonUnfinished = async () => {
    try {
      await abandon((await store.read()).publishing)
      return true
    } catch {
      return false
    }
  }

  const percentOf = (item, saved) => {
    const { parts } = planParts(item.size, COPY_PART_MIN)
    return Math.min(100, Math.floor((Object.keys(saved.parts ?? {}).length / parts) * 100))
  }

  const keyOf = ({ fileId, variant }) => `${fileId}/${variant}`
  const sameCopy = (a, b) => a.name === b.name && a.fileId === b.fileId && a.variant === b.variant

  const placeAll = async (action, plan, { onEvent, deadline }) => {
    for (const item of plan.place) {
      if ((await store.read()).placed.some((file) => sameCopy(file, item))) continue
      const key = keyOf(item)
      let outcome
      try {
        outcome = await siteFiles.place({
          ...item,
          progress: (await store.read()).publishing?.progress?.[key],
          deadline,
          save: async (saved) => {
            await store.update((state) => ({
              ...state,
              publishing: { ...state.publishing, progress: { ...state.publishing.progress, [key]: saved } },
            }))
            onEvent('placing', { name: item.name, percent: percentOf(item, saved) })
          },
        })
      } catch (error) {
        if (error?.code !== 'taken') throw error
        await store.update((state) => {
          const progress = omit(state.publishing?.progress ?? {}, key)
          return { ...state, publishing: state.publishing && { ...state.publishing, progress } }
        })
        if (action === 'undo') throw refused(nameTaken(item.name, plan.kind))
        return { taken: [item.name] }
      }
      if (!outcome.done) return { continued: true }
      onEvent('placing', { name: item.name, percent: 100 })
      const file = omit(item, 'ready')
      await store.update((state) => {
        const progress = omit(state.publishing?.progress ?? {}, key)
        return {
          ...state,
          placed: [...state.placed, { ...file, etag: outcome.etag }],
          publishing: state.publishing && { ...state.publishing, progress },
        }
      })
    }
    return {}
  }

  const commitAll = async (action, plan, intent) => {
    const message = `${intent.summary}\n\nPublished-From: editing page\nPublication-Id: ${intent.id}`
    let current = plan
    for (let retry = 0; ; retry += 1) {
      try {
        return { sha: (await repository.commit({ parent: current.parent, files: current.files, message })).sha }
      } catch (error) {
        if (error?.name === 'HeadMoved') {
          let again = null
          try {
            again = await planOf(action)
          } catch (refusal) {
            await takeOffPlaced()
            throw refusal
          }
          if (again.version !== plan.version) {
            await takeOffPlaced()
            await markUpdated(again.version)
            return { stale: true }
          }
          if (retry < COMMIT_RETRIES) {
            current = again
            // The record must name the commit this publication is really made on.
            intent.parent = again.parent
            intent.files = filesOf(again)
            await store.update((state) => ({
              ...state,
              publishing: state.publishing && { ...state.publishing, parent: intent.parent, files: intent.files },
            }))
            continue
          }
        }
        // The answer may have been lost after the commit was made.
        let found
        try {
          found = await repository.findPublication(intent.id)
        } catch {
          // Unknown whether the commit landed: the files stay until a later recovery settles it.
          throw new PublishFailed(`the commit failed: ${error.message}`)
        }
        if (found) return { sha: found.sha }
        await takeOffPlaced()
        throw new PublishFailed(`the commit failed: ${error.message}`)
      }
    }
  }

  const attempt = async (action, { version, onEvent, deadline }) => {
    if (await recover()) return { result: 'done' }
    await store.update((state) => ({ ...state, publishFailed: false }))

    const plan = await planOf(action)
    if (action === 'publish') {
      const taken = await collisions(plan)
      if (taken.length) {
        await renameTaken(taken)
        await markUpdated((await planOf(action)).version)
        return { result: 'stale' }
      }
    }
    if (plan.version !== version) {
      await markUpdated(plan.version)
      return { result: 'stale' }
    }

    if (plan.count === 0) throw refused(NOTHING_TO_DO[plan.kind])

    onEvent('progress', { label: 'Vérification des fichiers…' })
    await verify(action, plan)

    const previous = (await store.read()).publishing
    const wanted = new Map(plan.place.map((item) => [keyOf(item), item]))
    const intent = {
      id: previous?.id ?? newId(),
      kind: plan.kind,
      parent: plan.parent,
      files: filesOf(plan),
      count: plan.count,
      pageCount: plan.pageCount,
      // Taken now: messages may follow before an interrupted publication is finished.
      after: lastMessageId(await store.read()),
      place: plan.place,
      takeOff: plan.takeOff,
      summary: summaryOf({ kind: plan.kind, titles: plan.titles }),
      progress: await abandon(previous, (key, item) => wanted.get(key)?.name === item.name),
    }
    // Files left by an earlier attempt that this one does not need, or not under that name.
    await store.update((state) => ({ ...state, publishing: intent, notice: null }))
    for (const file of (await store.read()).placed) {
      if (plan.place.some((item) => sameCopy(file, item))) continue
      await siteFiles.takeOff({ name: file.name, etag: file.etag })
      await store.update((state) => ({ ...state, placed: state.placed.filter((other) => !sameCopy(other, file)) }))
    }

    onEvent('progress', { label: 'Mise en ligne des fichiers…' })
    const placing = await placeAll(action, plan, { onEvent, deadline })
    if (placing.continued) return { result: 'continue' }
    if (placing.taken) {
      await renameTaken(placing.taken)
      await store.update((state) => ({ ...state, publishing: null }))
      await markUpdated((await planOf(action)).version)
      return { result: 'stale' }
    }

    onEvent('progress', { label: 'Publication…' })
    const committed = await commitAll(action, plan, intent)
    if (committed.stale) {
      await store.update((state) => ({ ...state, publishing: null }))
      return { result: 'stale' }
    }
    await finish(intent, committed.sha)
    return { result: 'done' }
  }

  const perform = async (action, { version, onEvent = () => {}, deadline = now().getTime() + DEADLINE_MS } = {}) => {
    const lease = await store.lease('publish', BUSY[action === 'undo' ? await undoPlan.nextKind() : action])
    try {
      return await attempt(action, { version, onEvent, deadline })
    } catch (error) {
      if (error?.code !== 'refused') await store.update((state) => ({ ...state, publishFailed: true }))
      throw error
    } finally {
      await lease.release()
    }
  }

  return { perform, recover, takeOffPlaced, abandonUnfinished }
}

export const makePublisher = ({ store, bucket, repository, siteFiles, uploads, now, newId, siteOrigin = null, limitReached = async () => false }) => {
  const draft = makeDraft({ store, repository, siteFiles, uploads, newId, siteOrigin })
  const undoPlan = makeUndoPlan({ store, bucket, repository, siteFiles, uploads, siteOrigin })
  const engine = makeEngine({ store, bucket, repository, siteFiles, uploads, now, newId, draft, undoPlan })
  const view = makeView({ store, draft, undoPlan, engine, limitReached })

  return {
    currentDraft: async () => {
      const found = await draft.currentDraft()
      const rest = { ...found, added: found.place }
      delete rest.head
      delete rest.snapshot
      delete rest.place
      return rest
    },
    // What the assistant reads and extends: the content of `main` and the draft replayed on it.
    workingCopy: async () => {
      const { snapshot, operations, files } = await draft.currentDraft()
      return { snapshot, operations, files }
    },
    lastPublication: undoPlan.last,
    // Publications and undos after the one with this id, oldest first; all of them when it is null or gone.
    publicationsSince: async (id) => {
      const records = []
      for (const { key } of await bucket.list('publications/')) {
        const record = (await bucket.getJson(key))?.value
        if (record) records.push(record)
      }
      records.sort((a, b) => a.at.localeCompare(b.at))
      return records.slice(records.findIndex((record) => record.id === id) + 1)
    },
    publish: (options) => engine.perform('publish', options),
    undo: (options) => engine.perform('undo', options),
    previewUndo: async () => {
      await undoPlan.plan()
      await store.update((state) => ({ ...state, undoPreview: true }))
      return view()
    },
    cancelUndo: async () => {
      await store.update((state) => ({ ...state, undoPreview: false }))
      return view()
    },
    discard: makeDiscard({ store, uploads, engine }),
    view,
  }
}

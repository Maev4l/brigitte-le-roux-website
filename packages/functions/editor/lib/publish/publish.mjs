import { renameLinks } from '../draft/links.mjs'
import { freeName } from '../files/names.mjs'
import { isJpeg, looksRight } from '../files/types.mjs'
import { makeDiscard } from './discard.mjs'
import { makeDraft } from './draft.mjs'
import { makeCopies, progressIn, withoutProgress } from './copies.mjs'
import { isUnfinished, makeForward, publicationsOf } from './forward.mjs'
import { makeView } from './view.mjs'
import {
  BUSY,
  DEADLINE_MS,
  PublishFailed,
  blobOf,
  omit,
  refused,
  summaryOf,
} from './shared.mjs'

export { PublishFailed } from './shared.mjs'

const COMMIT_RETRIES = 3

const filesOf = (plan) =>
  [...plan.files].map(([path, source]) => ({ path, before: plan.snapshot.files.get(path)?.blob, after: blobOf(source) }))

const NOTHING_TO_DO = "Il n'y a rien à publier."

const lastMessageId = (state) => state.messages.at(-1)?.id ?? null

const sameCopy = (a, b) => a.name === b.name && a.fileId === b.fileId && a.variant === b.variant

export const makeEngine = ({ store, repository, siteFiles, cache, uploads, now, newId, draft }) => {
  const copies = makeCopies({ store, siteFiles })
  const forward = makeForward({ store, siteFiles, cache, uploads })

  // What publishing the draft as it is now would do.
  const planOf = async () => {
    const found = await draft.currentDraft()
    return {
      ...found,
      parent: found.head,
      count: found.changes.count,
      pageCount: found.changes.pageCount,
      titles: found.changes.pages.map(({ title }) => title),
    }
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

  const verify = async (plan) => {
    const attached = new Map((await store.read()).attachments.map((a) => [a.id, a]))
    for (const item of [...plan.place, ...plan.replace]) {
      const ready = attached.get(item.fileId)?.status === 'ready' && item.ready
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
    await store.update((state) => {
      let { operations, attachments } = state
      for (const taken of names) {
        const attachment = attachments.find((a) => a.name === taken)
        if (!attachment) continue
        const others = attachments.filter((a) => a !== attachment).map((a) => a.name)
        const chosen = freeName(taken, [...site, ...others])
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
        const expected = progressIn(publishing, 'place', item.name)?.expected
        return !(expected && expected === site.get(name))
      })
      .map(({ name }) => name)
  }

  // In one write: the pages are online, so the draft that made them is empty. For a publication
  // without pages, this is the moment it is published. From here it only goes forward.
  const goOnline = (sha) =>
    store.update((state) => {
      const { publishing } = state
      const published = new Set([...(publishing.place ?? []), ...(publishing.replace ?? [])].map(({ fileId }) => fileId))
      return {
        ...state,
        publishing: { ...publishing, online: { sha, at: now().toISOString() }, swapped: [], cleared: [] },
        operations: [],
        attachments: state.attachments.filter(({ id }) => !published.has(id)),
        placed: [],
        notice: null,
        publishFailed: false,
      }
    })

  // Finds out whether an interrupted publication did reach `main`, and goes on with it if so.
  // Null when there is nothing to finish.
  const recover = async (options = {}) => {
    const { publishing } = await store.read()
    if (!publishing) return null
    if (!publishing.online) {
      const found = await repository.findPublication(publishing.id)
      if (!found) return null
      await goOnline(found.sha)
    }
    return forward.run({ deadline: now().getTime() + DEADLINE_MS, ...options })
  }

  const abandonUnfinished = async () => {
    try {
      await copies.abandon((await store.read()).publishing)
      return true
    } catch {
      return false
    }
  }

  // Gives up a publication whose pages are not online: new files come off, prepared copies go.
  const giveUp = async () => {
    await takeOffPlaced()
    await abandonUnfinished()
    await store.update((state) => ({ ...state, publishing: null }))
  }

  // The site is not the one the user agreed on any more.
  const stale = async () => {
    await giveUp()
    await markUpdated((await planOf()).version)
    return { result: 'stale' }
  }

  const placeAll = async (plan, { onEvent, deadline }) => {
    for (const item of plan.place) {
      if ((await store.read()).placed.some((file) => sameCopy(file, item))) continue
      let outcome
      try {
        outcome = await copies.place(item, { onEvent, deadline })
      } catch (error) {
        if (error?.code !== 'taken') throw error
        await copies.dropProgress('place', item.name)
        return { taken: [item.name] }
      }
      if (!outcome.done) return { continued: true }
      onEvent('placing', { name: item.name, percent: 100 })
      const file = omit(item, 'ready')
      await store.update((state) => ({
        ...state,
        placed: [...state.placed, { ...file, etag: outcome.etag }],
        publishing: state.publishing && withoutProgress(state.publishing, 'place', item.name),
      }))
    }
    return {}
  }

  // The stored intent must name the commit this publication is really made on.
  const madeOn = (intent, plan) => {
    intent.parent = plan.parent
    intent.files = filesOf(plan)
    return copies.patch((publishing) => ({ ...publishing, parent: intent.parent, files: intent.files }))
  }

  // The commit is made on the head that was checked. Without a changed page there is none.
  const commitAll = async (plan, intent) => {
    const message = `${intent.summary}\n\nPublished-From: editing page\nPublication-Id: ${intent.id}`
    let current = plan
    if (current.files.size === 0) return { sha: null }
    for (let retry = 0; ; retry += 1) {
      try {
        return { sha: (await repository.commit({ parent: current.parent, files: current.files, message })).sha }
      } catch (error) {
        if (error?.name === 'HeadMoved') {
          let again = null
          try {
            again = await planOf()
          } catch (refusal) {
            await takeOffPlaced()
            throw refusal
          }
          if (again.version !== plan.version) return { stale: true }
          if (retry < COMMIT_RETRIES) {
            current = again
            await madeOn(intent, again)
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

  // Archives what goes away, then copies what comes: new files under their name, replacements out of sight.
  const copyAll = async (plan, { onEvent, deadline }) => {
    // Files left by an earlier attempt that this one does not need, or not under that name.
    for (const file of (await store.read()).placed) {
      if (plan.place.some((item) => sameCopy(file, item))) continue
      await siteFiles.takeOff({ name: file.name, etag: file.etag })
      await store.update((state) => ({ ...state, placed: state.placed.filter((other) => !sameCopy(other, file)) }))
    }

    const leaving = [...plan.replace.map(({ name, current }) => ({ name, ...current })), ...plan.remove]
    for (const file of leaving) {
      if (!(await copies.archive(file, { deadline }))) return { continued: true }
    }

    onEvent('progress', { label: 'Mise en ligne des fichiers…' })
    const placing = await placeAll(plan, { onEvent, deadline })
    if (placing.continued || placing.taken) return placing

    for (const item of plan.replace) {
      if (!(await copies.prepare(item, { onEvent, deadline }))) return { continued: true }
    }
    return {}
  }

  // All that comes before the commit. Gives the plan and the intent to commit, or the `result` that
  // ends the request.
  const beforeCommit = async ({ version, onEvent, deadline }) => {
    const plan = await planOf()
    const taken = await collisions(plan)
    if (taken.length) await renameTaken(taken)
    // A change seen between two requests of a long copy: what the earlier ones did is given up too.
    // `recover` came first, so the pages of that publication are known not to be online.
    if (taken.length || plan.version !== version) return stale()

    if (plan.count === 0) throw refused(NOTHING_TO_DO)

    onEvent('progress', { label: 'Vérification des fichiers…' })
    await verify(plan)

    const previous = (await store.read()).publishing
    const same = (items, name) => {
      const item = items.find((candidate) => candidate.name === name)
      const earlier = [...(previous?.place ?? []), ...(previous?.replace ?? [])].find((candidate) => candidate.name === name)
      return Boolean(item && earlier && sameCopy(item, earlier))
    }
    const leaving = new Map([
      ...plan.replace.map(({ name, current }) => [name, current.etag]),
      ...plan.remove.map(({ name, etag }) => [name, etag]),
    ])
    const keeps = { place: (name) => same(plan.place, name), prepare: (name) => same(plan.replace, name), archive: (name) => leaving.has(name) }
    const intent = {
      id: previous?.id ?? newId(),
      parent: plan.parent,
      files: filesOf(plan),
      count: plan.count,
      pageCount: plan.pageCount,
      // Taken now: messages may follow before an interrupted publication is finished.
      after: lastMessageId(await store.read()),
      summary: summaryOf({ titles: plan.titles }),
      place: plan.place,
      replace: plan.replace,
      remove: plan.remove,
      progress: await copies.abandon(previous, (kind, name) => keeps[kind]?.(name)),
      // A version that is in the archive already is not copied a second time.
      archived: Object.fromEntries(
        Object.entries(previous?.archived ?? {}).filter(([name, { etag }]) => leaving.get(name) === etag),
      ),
      online: null,
      swapped: [],
      cleared: [],
    }
    await store.update((state) => ({ ...state, publishing: intent, notice: null }))

    try {
      const copied = await copyAll(plan, { onEvent, deadline })
      if (copied.continued) return { result: 'continue' }
      if (copied.taken) {
        await renameTaken(copied.taken)
        return await stale()
      }
      // The copies may have taken long: what goes away must still be what the user saw, and unused.
      const checked = await planOf()
      if (checked.version !== plan.version) return await stale()
      await madeOn(intent, checked)
      return { checked, intent }
    } catch (error) {
      if (error?.code === 'changed') return stale()
      if (error?.code === 'refused' || error?.code === 'publish') throw error
      throw new PublishFailed(`a file could not be copied: ${error.message}`)
    }
  }

  const attempt = async ({ version, onEvent, deadline }) => {
    const finishing = await recover({ onEvent, deadline })
    if (finishing) return { result: finishing }
    await store.update((state) => ({ ...state, publishFailed: false }))

    // `recover` has established that the pages are not online: until they are, any failure leaves
    // the site as it was, whichever request put a new file there. Not so when `recover` itself fails,
    // as the commit may then have been made. `commitAll` settles that question for its own failures.
    let ready
    try {
      ready = await beforeCommit({ version, onEvent, deadline })
    } catch (error) {
      await takeOffPlaced()
      throw error
    }
    if (ready.result) return ready
    const { checked, intent } = ready

    onEvent('progress', { label: 'Publication…' })
    const committed = await commitAll(checked, intent)
    if (committed.stale) return stale()
    await goOnline(committed.sha)
    return { result: await forward.run({ onEvent, deadline }) }
  }

  const perform = async ({ version, onEvent = () => {}, deadline = now().getTime() + DEADLINE_MS } = {}) => {
    const lease = await store.lease('publish', BUSY)
    try {
      return await attempt({ version, onEvent, deadline })
    } catch (error) {
      if (error?.code !== 'refused') await store.update((state) => ({ ...state, publishFailed: true }))
      throw error
    } finally {
      await lease.release()
    }
  }

  return { perform, recover, takeOffPlaced, abandonUnfinished }
}

export const makePublisher = ({ store, repository, siteFiles, cache, uploads, now, newId, siteOrigin = null, limitReached = async () => false }) => {
  const draft = makeDraft({ store, repository, siteFiles, uploads, newId, siteOrigin })
  const engine = makeEngine({ store, repository, siteFiles, cache, uploads, now, newId, draft })
  const view = makeView({ store, draft, engine, now, limitReached })
  const publications = async () => publicationsOf(await store.read())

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
    lastPublication: async () => (await publications()).at(-1) ?? null,
    // Publications after the one with this id, oldest first; all of them when it is null or gone.
    publicationsSince: async (id) => {
      const all = await publications()
      return all.slice(all.findIndex((publication) => publication.id === id) + 1)
    },
    // Whether the last publication is online with files still to replace or delete.
    unfinished: async () => isUnfinished(await store.read()),
    publish: engine.perform,
    discard: makeDiscard({ store, uploads, engine }),
    view,
  }
}

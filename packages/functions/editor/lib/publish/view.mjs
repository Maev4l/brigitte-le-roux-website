import { isUnfinished, leftOf, publicationsOf } from './forward.mjs'
import { BUSY, PublishFailed } from './shared.mjs'

// Opening the page must not wait for a long copy: the user sees what is left and finishes it.
const OPENING_MS = 10_000

// An attached file as the page shows it: under the name the computer of the user gave it.
export const fileView = ({ id, name, given, type, size, status }) => ({ id, name: given ?? name, type, size, status })

// The state view of the contract: what the page shows, made from the stored state and the draft.
export const makeView = ({ store, draft, engine, now, limitReached }) => async () => {
  const first = await store.read()
  if (first.publishing && !first.busy) {
    // Under the lease, so that a publication starting meanwhile is not finished twice.
    let lease = null
    try {
      lease = await store.lease('publish', BUSY)
      await engine.recover({ deadline: now().getTime() + OPENING_MS })
    } catch (error) {
      if (!(error instanceof PublishFailed) && error?.code !== 'busy') throw error
    } finally {
      await lease?.release()
    }
  }
  const current = await draft.currentDraft()
  const after = await store.read()

  const { publishing } = after
  const unfinished = isUnfinished(after)
  // Online with no file left: published, even before the write that adds it to the list.
  const done = Boolean(publishing?.online) && !unfinished

  // Only what the page shows of a publication.
  const publications = publicationsOf(after).map(({ id, count, pageCount = null, at, after: message }) => ({
    id,
    count,
    pageCount,
    at,
    after: message,
  }))
  const last = publications.at(-1)
  const notice = after.notice?.version === current.version ? after.notice.kind : null
  const interrupted = !done && Boolean(after.publishFailed || (publishing && !after.busy))

  let panel = null
  if (unfinished) {
    // Before any draft: nothing else can be published until this is finished.
    const described = await draft.describeLeft(leftOf(publishing))
    panel = {
      kind: 'unfinished',
      count: described.count,
      pageCount: described.pageCount,
      pages: described.pages,
      // Only a publication that is running may still finish it: an answer of the assistant does not.
      error: after.busy?.kind === 'publish' ? null : 'failed',
      notice: null,
      publication: null,
    }
  } else if (current.changes.count > 0) {
    panel = {
      kind: 'draft',
      count: current.changes.count,
      pageCount: current.changes.pageCount,
      pages: current.changes.pages,
      error: interrupted ? 'failed' : null,
      notice,
      publication: null,
    }
  } else if ((done || after.showPublished) && last) {
    panel = {
      kind: 'published',
      count: last.count,
      // Unknown for a publication recorded without it, which is not the same as no page.
      pageCount: last.pageCount,
      pages: [],
      error: null,
      notice: null,
      publication: { id: last.id, at: last.at },
    }
  }

  const sent = sentIds(after)
  return {
    version: current.version,
    messages: after.messages.map(({ id, from, text, files, failed }) => ({ id, from, text, files, failed })),
    attachments: after.attachments.filter(({ id }) => !sent.has(id)).map(fileView),
    busy: after.busy ? { kind: after.busy.kind, label: after.busy.label } : null,
    publications,
    panel,
    limitReached: await limitReached(),
  }
}

// Files already sent with a message are no longer "attached, not sent yet".
export const sentIds = (state) => new Set(state.messages.flatMap((message) => (message.files ?? []).map((file) => file.id)))

import { BUSY_PUBLISH, PublishFailed } from './shared.mjs'

const fileView = ({ id, name, type, size, status }) => ({ id, name, type, size, status })

// The state view of the contract: what the page shows, made from the stored state and the draft.
export const makeView = ({ store, draft, undoPlan, engine, limitReached }) => async () => {
  const first = await store.read()
  if (first.publishing && !first.busy) {
    // Under the lease, so that a publication starting meanwhile is not finished twice.
    let lease = null
    try {
      lease = await store.lease('publish', BUSY_PUBLISH)
      await engine.recover()
    } catch (error) {
      if (!(error instanceof PublishFailed) && error?.code !== 'busy') throw error
    } finally {
      await lease?.release()
    }
  }
  const current = await draft.currentDraft()
  const after = await store.read()

  let undo = null
  if (after.undoPreview) {
    try {
      undo = await undoPlan.plan()
    } catch (error) {
      if (error?.code !== 'refused') throw error
    }
  }

  const last = await undoPlan.last()
  const source = undo ?? current
  const notice = after.notice?.version === source.version ? after.notice.kind : null
  const interrupted = Boolean(after.publishFailed || (after.publishing && !after.busy))

  let panel = null
  if (undo || current.changes.count > 0) {
    panel = {
      kind: undo ? 'undo' : 'draft',
      count: source.changes.count,
      pages: source.changes.pages,
      error: interrupted ? 'failed' : null,
      notice,
      publication: null,
    }
  } else if (after.showPublished && last) {
    let canUndo = false
    try {
      await undoPlan.plan()
      canUndo = true
    } catch (error) {
      if (error?.code !== 'refused') throw error
    }
    panel = {
      kind: 'published',
      count: last.count,
      pages: [],
      error: null,
      notice: null,
      publication: { id: last.id, at: last.at, kind: last.kind, canUndo },
    }
  }

  const sent = sentIds(after)
  return {
    version: source.version,
    messages: after.messages.map(({ id, from, text, files, failed }) => ({ id, from, text, files, failed })),
    attachments: after.attachments.filter(({ id }) => !sent.has(id)).map(fileView),
    busy: after.busy ? { kind: after.busy.kind, label: after.busy.label } : null,
    panel,
    limitReached: await limitReached(),
  }
}

// Files already sent with a message are no longer "attached, not sent yet".
export const sentIds = (state) => new Set(state.messages.flatMap((message) => (message.files ?? []).map((file) => file.id)))

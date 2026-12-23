// What the conversation shows, in order, and when it must move. Kept free of React and of the
// DOM so that every case can be checked from plain data.

const BLOCK = { type: 'block', id: 'block' }

export const isUndoing = (kind) => kind === 'undo' || kind === 'restore'

const traceItem = (publication) => ({ type: 'trace', id: publication.id, publication })

// Messages and publications are stored apart: each publication names the message it follows.
const merge = (messages, publications) => {
  const known = new Set(messages.map((message) => message.id))
  const following = (id) => publications.filter((publication) => publication.after === id).map(traceItem)
  return [
    ...following(null),
    ...messages.flatMap((message) => [{ type: 'message', id: message.id, message }, ...following(message.id)]),
    // A message that is no longer there must not make its publication disappear.
    ...publications.filter(({ after }) => after !== null && !known.has(after)).map(traceItem),
  ]
}

// A request that is neither answered nor failed is still being answered.
const isWaiting = (item) => item?.type === 'message' && item.message.from === 'user' && !item.message.failed

export const flowOf = ({ messages, publications, panel }) => {
  // A conversation stored by an earlier version may have no list of publications.
  const items = merge(messages, publications ?? [])
  if (!panel) return items
  if (panel.kind === 'published') {
    // The result and its trace say the same thing: only one of them is shown.
    const index = items.findIndex((item) => item.type === 'trace' && item.id === panel.publication?.id)
    return index < 0 ? [...items, BLOCK] : items.toSpliced(index, 1, BLOCK)
  }
  // An undo was just asked for, so it goes last, whereas a draft stays with what it came from.
  if (isUndoing(panel.kind)) return items.toSpliced(isWaiting(items.at(-1)) ? -1 : items.length, 0, BLOCK)
  return items.toSpliced(items.findLastIndex((item) => !isWaiting(item)) + 1, 0, BLOCK)
}

export const momentOf = ({ messages, publications, panel }, working) => ({
  asked: messages.filter((message) => message.from === 'user').length,
  kind: panel?.kind ?? null,
  lastPublished: publications?.at(-1)?.id ?? null,
  failed: panel?.error === 'failed',
  publishing: working === 'publish',
})

// Only what the user asked for moves them from where they are reading; an answer that arrives does not.
export const goesToEnd = (before, now) =>
  !before ||
  now.asked > before.asked ||
  now.publishing !== before.publishing ||
  now.lastPublished !== before.lastPublished ||
  (now.kind !== before.kind && isUndoing(now.kind))

export const focusesTitle = (before, now, inMessageBox) => {
  if (!before) return false
  // The outcome of a publication matters more than not interrupting someone who is typing.
  if (now.lastPublished !== before.lastPublished) return true
  if (now.failed && (!before.failed || (before.publishing && !now.publishing))) return true
  if (inMessageBox || now.kind === null || now.kind === before.kind) return false
  return isUndoing(now.kind) || isUndoing(before.kind)
}

import { STATE_KEY } from './state.mjs'

const KEEP_MS = 90 * 86400_000

const fileId = (key) => key.split('/')[1]

// The fields of the state that name a private file.
const idsIn = (state) => new Set([
  ...(state.attachments ?? []).map(({ id }) => id),
  ...(state.messages ?? []).flatMap(({ files }) => (files ?? []).map(({ id }) => id)),
  ...(state.operations ?? []).map(({ args }) => args?.fileId),
  ...(state.placed ?? []).map(({ fileId: id }) => id),
  ...[...(state.publishing?.place ?? []), ...(state.publishing?.takeOff ?? [])].map(({ fileId: id }) => id),
].filter((id) => typeof id === 'string'))

// Deletes what is older than 90 days: the conversation, its files and old publication records.
export const sweep = async ({ bucket, now }) => {
  const cutoff = now().getTime() - KEEP_MS
  const doomed = []

  const stateFound = await bucket.getJson(STATE_KEY)
  const stateExpired = Boolean(stateFound) && new Date(stateFound.value.updatedAt).getTime() <= cutoff
  if (stateExpired) doomed.push(STATE_KEY)
  const liveIds = stateFound && !stateExpired ? idsIn(stateFound.value) : new Set()

  const protectedIds = new Set()
  for (const { key } of await bucket.list('publications/')) {
    const record = (await bucket.getJson(key))?.value
    if (record && new Date(record.at).getTime() > cutoff) {
      // The private copies are what an undo of this publication, or of its undo, puts back.
      for (const id of record.files ?? []) if (typeof id === 'string') protectedIds.add(id)
      for (const { fileId } of [...(record.added ?? []), ...(record.removed ?? [])]) protectedIds.add(fileId)
    } else {
      doomed.push(key)
    }
  }

  for (const { key, lastModified } of await bucket.list('files/')) {
    const id = fileId(key)
    if (protectedIds.has(id)) continue
    if (stateExpired || (!liveIds.has(id) && lastModified.getTime() <= cutoff)) doomed.push(key)
  }

  await bucket.remove(doomed)
  return { removed: doomed.length }
}

import { isUnfinished } from '../publish/forward.mjs'
import { writeCondition } from './bucket.mjs'
import { STATE_KEY, emptyState } from './state.mjs'

const KEEP_MS = 90 * 86400_000

const fileId = (key) => key.split('/')[1]

// The fields of the state that name a private file.
const idsIn = (state) => new Set([
  ...(state.attachments ?? []).map(({ id }) => id),
  ...(state.messages ?? []).flatMap(({ files }) => (files ?? []).map(({ id }) => id)),
  ...(state.operations ?? []).map(({ args }) => args?.fileId),
  ...(state.placed ?? []).map(({ fileId: id }) => id),
  ...(state.publishing?.place ?? []).map(({ fileId: id }) => id),
  ...(state.publishing?.replace ?? []).map(({ fileId: id }) => id),
].filter((id) => typeof id === 'string'))

// What outlives an expired conversation. Its pages are online, so only the record and the files it
// names can still bring the site in line with them. `updatedAt` stays: the state is still expired.
const unfinishedOnly = ({ publishing, publishFailed, updatedAt }) => ({
  ...emptyState(() => new Date(updatedAt)),
  publishing,
  publishFailed,
})

// Deletes what is older than 90 days: the conversation and its files. A publication that is
// online and unfinished is not deleted, whatever its age.
export const sweep = async ({ bucket, now }) => {
  const cutoff = now().getTime() - KEEP_MS
  const doomed = []

  const stateFound = await bucket.getJson(STATE_KEY)
  const stateExpired = Boolean(stateFound) && new Date(stateFound.value.updatedAt).getTime() <= cutoff
  let kept = stateFound?.value
  if (stateExpired) {
    kept = isUnfinished(stateFound.value) ? unfinishedOnly(stateFound.value) : null
    // Conditional: a publication being finished right now must not be written over.
    if (kept) await bucket.putJson(STATE_KEY, kept, writeCondition(stateFound))
    else doomed.push(STATE_KEY)
  }
  const liveIds = kept ? idsIn(kept) : new Set()

  // The records that the earlier version kept to undo a publication: nothing reads them any more.
  for (const { key } of await bucket.list('publication')) doomed.push(key)

  for (const { key, lastModified } of await bucket.list('files/')) {
    const id = fileId(key)
    // With the conversation go all its files, however recent.
    if (!liveIds.has(id) && (stateExpired || lastModified.getTime() <= cutoff)) doomed.push(key)
  }

  await bucket.remove(doomed)
  return { removed: doomed.length }
}

import { randomUUID } from 'node:crypto'
import { busyError, retryOnConflict, writeCondition } from './bucket.mjs'

export const STATE_KEY = 'state.json'
export const LEASE_MS = 60_000
export const RENEW_MS = 20_000
export const STALE_MS = 2 * 3600_000

export const emptyState = (now) => ({
  messages: [],
  modelMessages: [],
  attachments: [],
  operations: [],
  busy: null,
  placed: [],
  publishing: null,
  // Kept apart from the messages, so that answering and retrying only ever see real messages.
  publications: [],
  showPublished: false,
  updatedAt: now().toISOString(),
})

// An expired lease means the work died: free it and fail the message nobody answered.
const settle = (state, now) => {
  if (!state.busy || new Date(state.busy.until) > now()) return state
  const next = { ...state, busy: null }
  const last = state.messages.at(-1)
  if (state.busy.kind === 'answer' && last?.from === 'user' && !last.failed) {
    next.messages = [...state.messages.slice(0, -1), { ...last, failed: true }]
  }
  return next
}

// What the earlier version left behind: a question about undoing, and a publication or an undo it
// did not finish. Only that version listed files to take off. Such work is dropped, not finished.
// Its new files are forgotten too: its pages may be online, and a file listed in `placed` is taken off.
const withoutLeftovers = (state) => {
  const { undoPreview, ...kept } = state
  if (!kept.publishing?.takeOff) return undoPreview === undefined ? state : kept
  return { ...kept, placed: [], publishing: null, publishFailed: false }
}

export const makeStateStore = ({ bucket, now, log = () => {} }) => {
  const load = async () => {
    const found = await bucket.getJson(STATE_KEY)
    return { state: settle(withoutLeftovers(found?.value ?? emptyState(now)), now), found }
  }

  // Reads again and applies again when another writer got there first.
  // A change that returns the state it was given, untouched, writes nothing.
  const mutate = (change, { touch }) =>
    retryOnConflict(async () => {
      const { state, found } = await load()
      const given = structuredClone(state)
      const changed = await change(given)
      if (changed === given && !touch) return changed
      const next = touch ? { ...changed, updatedAt: now().toISOString() } : changed
      await bucket.putJson(STATE_KEY, next, writeCondition(found))
      return next
    })

  const isStale = (state) =>
    now().getTime() - new Date(state.updatedAt).getTime() > STALE_MS && !hasWork(state)

  const hasWork = (state) =>
    state.operations.length > 0 ||
    state.attachments.length > 0 ||
    state.publishing !== null ||
    (state.busy !== null && new Date(state.busy.until) > now())

  // `clientId` names the message being answered, so that the same message sent again is recognized.
  const lease = async (kind, label, { clientId } = {}) => {
    const owner = randomUUID()
    const extend = (state) => ({
      ...state,
      busy: { kind, label, until: new Date(now().getTime() + LEASE_MS).toISOString(), owner, ...(clientId && { clientId }) },
    })
    await mutate((state) => {
      if (state.busy) throw busyError()
      return extend(state)
    }, { touch: false })

    // Lost once another request holds the lease: this work can no longer count on it.
    let lost = false
    const renew = () =>
      mutate((state) => {
        if (state.busy?.owner === owner) return extend(state)
        lost = true
        return state
      }, { touch: false })
    const timer = setInterval(async () => {
      try {
        await renew()
        if (lost) {
          clearInterval(timer)
          log({ event: 'lease', action: 'renew', outcome: 'lost' })
        }
      } catch (error) {
        log({ event: 'lease', action: 'renew', outcome: 'failed', class: error?.constructor?.name })
      }
    }, RENEW_MS)
    timer.unref?.()
    return {
      renew,
      lost: () => lost,
      release: async () => {
        clearInterval(timer)
        await mutate((state) => (state.busy?.owner === owner ? { ...state, busy: null } : state), { touch: false })
      },
    }
  }

  return {
    read: async () => (await load()).state,
    update: (change) => mutate(change, { touch: true }),
    lease,
    reset: () => mutate(() => emptyState(now), { touch: false }),
    // Only called when the page opens, never while it is in use.
    openIfStale: async () => {
      const { state } = await load()
      if (!isStale(state)) return state
      // Checked again on the state the write is based on.
      return mutate((current) => (isStale(current) ? emptyState(now) : current), { touch: false })
    },
  }
}

import { PublishFailed } from './shared.mjs'

// Empties the conversation, the draft, the attached files and the files placed on the site.
// The last publication is kept, so that it can still be undone.
export const makeDiscard = ({ store, uploads, engine }) => async () => {
  const lease = await store.lease('publish', 'Abandon en cours…')
  try {
    try {
      await engine.recover()
    } catch (error) {
      throw new PublishFailed(`an interrupted publication could not be checked: ${error.message}`)
    }
    if (!(await engine.takeOffPlaced())) throw new PublishFailed('files placed on the site could not be taken off')
    if (!(await engine.abandonUnfinished())) throw new PublishFailed('unfinished copies to the site could not be abandoned')
    for (const { id } of (await store.read()).attachments) await uploads.remove(id)
    await store.reset()
  } finally {
    await lease.release()
  }
}

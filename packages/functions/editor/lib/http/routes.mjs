import { routePath } from 'hono/route'
import { sentIds } from '../publish/view.mjs'
import { ENTER_VALUES } from '../store/settings.mjs'
import { describeError } from './log.mjs'
import { streamResponse } from './stream.mjs'

const MAX_TEXT = 20_000
const ANSWER_LABEL = 'Réflexion en cours…'

const STATUS = { session: 401, busy: 409, stale: 409, limit: 429, 'too-long': 413, refused: 422 }
const KNOWN = new Set(['busy', 'refused', 'model', 'publish', 'stale', 'limit', 'too-long', 'incomplete'])

const refuse = (reason) => Object.assign(new Error(reason), { code: 'refused', reason })
const failure = (code) => Object.assign(new Error(code), { code })

// The body of an error answer, or of an `error` event. Unexpected errors are logged, without their message.
export const bodyOf = (error, route, log) => {
  if (error?.code === 'incomplete') return { code: 'refused', reason: "Le fichier n'est pas arrivé en entier. Réessayez." }
  if (KNOWN.has(error?.code)) return { code: error.code, ...(error.code === 'refused' ? { reason: error.reason ?? error.message } : {}) }
  // An error wrapped on its way up is described by the one that caused it.
  log({ event: 'error', route, code: 'unknown', ...describeError(error?.cause ?? error, route) })
  return { code: 'unknown' }
}

const readJson = async (c) => {
  try {
    const body = await c.req.json()
    return body && typeof body === 'object' ? body : {}
  } catch {
    return {}
  }
}

export const registerRoutes = (app, { store, usage, publisher, assistant, uploads, settings, sweep, deployment, log, newId, pingMs }) => {
  const label = (c) => `${c.req.method} ${routePath(c)}`

  const handle = (fn) => async (c) => {
    try {
      return await fn(c)
    } catch (error) {
      const body = bodyOf(error, label(c), log)
      return c.json(body, STATUS[body.code] ?? 500)
    }
  }
  const view = async (c) => c.json(await publisher.view())

  const stateOnly = (route) =>
    streamResponse({
      work: async () => ({ type: 'state', data: await publisher.view() }),
      toError: (error) => bodyOf(error, route, log),
      pingMs,
    })

  // A lease left behind only shows the page as busy until it runs out, so its failure is logged, not raised.
  const release = async (lease, route) => {
    try {
      await lease.release()
    } catch (error) {
      log({ event: 'lease', action: 'release', outcome: 'failed', route, class: error?.constructor?.name })
    }
  }

  // Runs a long piece of work on a stream. The lease is kept until the work is done, even if the client has gone.
  const answer = async (c, { prepare, clientId }) => {
    const route = label(c)
    const lease = await store.lease('answer', ANSWER_LABEL, { clientId })
    let ready
    try {
      ready = await prepare()
    } catch (error) {
      await release(lease, route)
      throw error
    }
    if (ready === 'duplicate') {
      await release(lease, route)
      return stateOnly(route)
    }
    return streamResponse({
      work: async (send) => {
        try {
          await assistant.reply({ onEvent: send })
        } finally {
          await release(lease, route)
        }
        return { type: 'state', data: await publisher.view() }
      },
      toError: (error) => bodyOf(error, route, log),
      pingMs,
    })
  }

  const seen = async (clientId) => (await store.read()).messages.some((message) => message.clientId === clientId)

  app.get('/api/state', handle(async (c) => {
    if (c.req.query('open') === '1') await store.openIfStale()
    return view(c)
  }))

  app.post('/api/messages', handle(async (c) => {
    const { clientId, text, fileIds } = await readJson(c)
    const body = typeof text === 'string' ? text : ''
    const ids = Array.isArray(fileIds) ? [...new Set(fileIds.filter((id) => typeof id === 'string'))] : []
    if (typeof clientId !== 'string' || !clientId) throw refuse('Le message est incomplet.')
    if (body.length > MAX_TEXT) throw failure('too-long')
    if (!body.trim() && ids.length === 0) throw refuse('Écrivez un message ou joignez un fichier.')
    if (await seen(clientId)) return stateOnly(label(c))

    try {
      return await answer(c, {
        clientId,
        prepare: async () => {
          const state = await store.read()
          if (state.messages.some((message) => message.clientId === clientId)) return 'duplicate'
          const files = ids.map((id) => state.attachments.find((a) => a.id === id))
          if (files.includes(undefined)) throw refuse("Un des fichiers joints n'existe plus. Joignez-le de nouveau.")
          if (files.some((file) => file.status !== 'ready')) throw refuse("Un des fichiers joints n'est pas encore arrivé en entier. Attendez la fin de l'envoi.")
          if (!(await usage.take())) throw failure('limit')
          const message = {
            id: newId(),
            clientId,
            from: 'user',
            text: body,
            files: files.map(({ id, name, type, size, status }) => ({ id, name, type, size, status })),
            failed: false,
          }
          await store.update((current) => ({ ...current, messages: [...current.messages, message] }))
        },
      })
    } catch (error) {
      // The same message sent twice at once: the second one finds the first at work on it.
      if (error?.code === 'busy') {
        const state = await store.read()
        if (state.busy?.clientId === clientId || state.messages.some((message) => message.clientId === clientId)) return stateOnly(label(c))
      }
      throw error
    }
  }))

  app.post('/api/messages/retry', handle((c) =>
    answer(c, {
      prepare: async () => {
        const last = (await store.read()).messages.at(-1)
        if (last?.from !== 'user' || !last.failed) throw refuse("Il n'y a aucun message à renvoyer.")
        if (!(await usage.take())) throw failure('limit')
        await store.update((current) => ({
          ...current,
          messages: current.messages.map((message) => (message.id === last.id ? { ...message, failed: false } : message)),
        }))
      },
    }),
  ))

  // Publishing and undoing stream their progress. `continue` asks the client to call again.
  const publication = (run) => handle(async (c) => {
    const route = label(c)
    const { version } = await readJson(c)
    return streamResponse({
      work: async (send) => {
        const { result } = await run({ version, onEvent: send })
        return result === 'continue' ? { type: 'continue', data: {} } : { type: 'state', data: await publisher.view() }
      },
      toError: (error) => bodyOf(error, route, log),
      pingMs,
    })
  })
  app.post('/api/publish', publication((options) => publisher.publish(options)))
  app.post('/api/undo', publication((options) => publisher.undo(options)))

  app.post('/api/undo/preview', handle(async (c) => c.json(await publisher.previewUndo())))
  app.delete('/api/undo/preview', handle(async (c) => c.json(await publisher.cancelUndo())))
  app.post('/api/discard', handle(async (c) => {
    await publisher.discard()
    return view(c)
  }))

  app.post('/api/files', handle(async (c) => {
    const { name, size, photoSize } = await readJson(c)
    return c.json(await uploads.start({ name: String(name ?? ''), size, photoSize: photoSize ?? null }))
  }))
  app.get('/api/files/:id/links', handle(async (c) => {
    const id = c.req.param('id')
    const parts = (c.req.query('parts') ?? '').split(',').filter(Boolean).map(Number)
    const links = await uploads.links(id, parts)
    return c.json(c.req.query('photo') === '1' ? { links, photo: await uploads.photoLink(id) } : { links })
  }))
  app.get('/api/files/:id/missing', handle(async (c) => c.json({ parts: await uploads.missing(c.req.param('id')) })))
  app.post('/api/files/:id/complete', handle(async (c) => {
    await uploads.complete(c.req.param('id'))
    return view(c)
  }))
  app.delete('/api/files/:id', handle(async (c) => {
    const id = c.req.param('id')
    if (sentIds(await store.read()).has(id)) {
      throw refuse('Un fichier déjà envoyé ne peut pas être retiré.')
    }
    await uploads.remove(id)
    return view(c)
  }))

  // Kept apart from the state, so that a failure to read it never keeps the page from opening.
  app.get('/api/settings', handle(async (c) => c.json(await settings.read(c.get('claims').sub))))
  app.post('/api/settings', handle(async (c) => {
    const { enter } = await readJson(c)
    if (!ENTER_VALUES.includes(enter)) throw refuse("Ce réglage n'existe pas.")
    return c.json(await settings.write(c.get('claims').sub, { enter }))
  }))

  app.get('/api/deployment', handle(async (c) => c.json({ status: await deployment() })))

  // Lambda Web Adapter posts the scheduled event here. Only the daily sweep does anything.
  app.post('/events', handle(async (c) => {
    if ((await readJson(c)).job === 'sweep') await sweep()
    return c.json({ ok: true })
  }))
}

const decoder = () => new TextDecoder()
const encoder = new TextEncoder()

const hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

const fail = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra })

// Reads server-sent events from a byte stream. Decoding with `stream: true` keeps an accented
// letter that is cut between two chunks whole.
async function* events(body) {
  const reader = body.getReader()
  const text = decoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += text.decode(value ?? new Uint8Array(), { stream: !done })
      let end
      while ((end = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '')
        let type = 'message'
        const data = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) type = line.slice(6).trim()
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        }
        yield { type, data: data.length ? JSON.parse(data.join('\n')) : {} }
      }
      if (done) return
    }
  } catch (error) {
    if (error?.code) throw error
    throw fail('cut')
  }
}

// The settings window stays open while it saves: a connection that hangs must not hold it for ever.
const SAVE_MS = 20_000

export const makeApi = ({ auth, fetch: doFetch = (...a) => globalThis.fetch(...a), base = '' }) => {
  const request = async (method, path, body, signal) => {
    const headers = { 'x-session': auth.token() ?? '' }
    const init = { method, headers }
    if (signal) init.signal = signal
    if (method === 'POST') {
      init.body = JSON.stringify(body ?? {})
      headers['content-type'] = 'application/json'
      headers['x-amz-content-sha256'] = await hex(init.body)
    }
    try {
      return await doFetch(`${base}${path}`, init)
    } catch {
      throw fail(signal?.aborted ? 'aborted' : 'network')
    }
  }

  const refuse = async (response) => {
    const body = await response.json().catch(() => ({}))
    throw fail(response.status === 401 ? 'session' : (body.code ?? 'unknown'), body.reason ? { reason: body.reason } : {})
  }

  const json = async (method, path, body, signal) => {
    const response = await request(method, path, body, signal)
    if (!response.ok) await refuse(response)
    return response.json()
  }

  // An error event inside the stream means the function had accepted the message: `streamed` tells it from a refusal.
  const stream = async (path, body, onEvent, { signal } = {}) => {
    try {
      for (;;) {
        const response = await request('POST', path, body, signal)
        if (!response.ok) await refuse(response)
        let again = false
        let ended = false
        for await (const event of events(response.body)) {
          if (event.type === 'ping') continue
          if (event.type === 'continue') {
            again = true
            break
          }
          if (event.type === 'error') throw fail(event.data.code ?? 'unknown', { streamed: true, ...(event.data.reason ? { reason: event.data.reason } : {}) })
          onEvent(event)
          if (event.type === 'state') ended = true
        }
        if (again) continue
        if (!ended) throw fail('cut')
        return
      }
    } catch (error) {
      if (signal?.aborted && error?.code !== 'aborted') throw fail('aborted')
      throw error
    }
  }

  return {
    state: ({ open = false } = {}) => json('GET', open ? '/api/state?open=1' : '/api/state'),
    sendMessage: (body, onEvent, options) => stream('/api/messages', body, onEvent, options),
    retry: (onEvent, options) => stream('/api/messages/retry', {}, onEvent, options),
    publish: (body, onEvent, options) => stream('/api/publish', body, onEvent, options),
    undo: (body, onEvent, options) => stream('/api/undo', body, onEvent, options),
    previewUndo: () => json('POST', '/api/undo/preview', {}),
    cancelUndo: () => json('DELETE', '/api/undo/preview'),
    discard: () => json('POST', '/api/discard', {}),
    startFile: (body) => json('POST', '/api/files', body),
    fileLinks: (id, parts, { photo = false } = {}) =>
      json('GET', `/api/files/${encodeURIComponent(id)}/links?parts=${parts.join(',')}${photo ? '&photo=1' : ''}`),
    fileMissing: (id) => json('GET', `/api/files/${encodeURIComponent(id)}/missing`),
    completeFile: (id) => json('POST', `/api/files/${encodeURIComponent(id)}/complete`, {}),
    deleteFile: (id) => json('DELETE', `/api/files/${encodeURIComponent(id)}`),
    deployment: () => json('GET', '/api/deployment'),
    settings: () => json('GET', '/api/settings'),
    saveSettings: ({ enter }) => json('POST', '/api/settings', { enter }, AbortSignal.timeout(SAVE_MS)),
  }
}

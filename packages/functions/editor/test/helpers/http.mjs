import { createApp } from '../../lib/app.mjs'
import { makeLog } from '../../lib/http/log.mjs'
import { makeVerifier } from '../../lib/http/session.mjs'
import { makeSettings } from '../../lib/store/settings.mjs'
import { makeUsage } from '../../lib/store/usage.mjs'
import { CLIENT, POOL, makeIssuer } from './tokens.mjs'
import { setupAssistant } from './assistant.mjs'

export const parseEvents = (text) =>
  text
    .split('\n\n')
    .filter(Boolean)
    .map((block) => ({ event: block.match(/^event: (.*)$/m)[1], data: JSON.parse(block.match(/^data: (.*)$/m)[1]) }))

// The app on fakes, with tokens signed by a key made here.
export const setupApp = (script = [], { limit = 100, pingMs = 10_000, sweep = async () => ({ removed: 0 }), deployment } = {}) => {
  const s = setupAssistant(script)
  const issuer = makeIssuer()
  const usage = makeUsage({ bucket: s.bucket, now: () => new Date('2026-12-21T10:00:00Z'), limit })
  const lines = []
  const calls = { uploads: [] }
  const uploads = {
    start: async (body) => (calls.uploads.push(['start', body]), { id: 'f9', name: body.name, partSize: 16, parts: 1, photo: null }),
    links: async (id, parts) => (calls.uploads.push(['links', id, parts]), parts.map((part) => ({ part, url: `https://x/${part}` }))),
    missing: async (id) => (calls.uploads.push(['missing', id]), [3, 4]),
    complete: async (id) => (calls.uploads.push(['complete', id]), {}),
    remove: async (id) => (calls.uploads.push(['remove', id]), s.uploads.remove(id)),
  }
  const app = createApp({
    verify: makeVerifier({ userPoolId: POOL, clientId: CLIENT, jwks: issuer.jwks }),
    store: s.store,
    usage,
    publisher: s.publisher,
    assistant: s.assistant,
    uploads,
    settings: makeSettings({ bucket: s.bucket }),
    sweep,
    deployment: deployment ?? (async () => 'updated'),
    log: makeLog((line) => lines.push(JSON.parse(line))),
    now: () => new Date('2026-12-21T10:00:00Z'),
    newId: (() => { let n = 0; return () => `n${++n}` })(),
    pingMs,
  })
  const headers = (extra = {}) => ({ 'x-session': issuer.token(), 'content-type': 'application/json', ...extra })
  const call = (method, path, body, extra) =>
    app.request(path, { method, headers: headers(extra), ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { ...s, app, issuer, usage, lines, calls, call, headers, uploads }
}

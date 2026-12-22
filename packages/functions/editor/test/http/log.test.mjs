import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeError, makeLog } from '../../lib/http/log.mjs'

test('only the fixed fields are written, all others are dropped', () => {
  const lines = []
  const log = makeLog((line) => lines.push(line))
  log({ event: 'reply', outcome: 'ok', ms: 12, calls: 2, text: 'secret', message: 'secret', token: 'x' })
  assert.deepEqual(JSON.parse(lines[0]), { event: 'reply', outcome: 'ok', ms: 12, calls: 2 })
})

test('an error is described by its class and its place, never its message', () => {
  const error = new TypeError('the text of the user: bonjour')
  const described = describeError(error, 'POST /api/messages')
  assert.equal(described.class, 'TypeError')
  assert.match(described.place, /^POST \/api\/messages log\.test\.mjs:\d+/)
  assert.ok(!JSON.stringify(described).includes('bonjour'))
})

test('a thrown value that is not an error still gives a class', () => {
  assert.equal(describeError('oops', 'GET /x').class, 'String')
})

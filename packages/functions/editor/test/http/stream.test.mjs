import { test } from 'node:test'
import assert from 'node:assert/strict'
import { streamResponse } from '../../lib/http/stream.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const parse = (text) =>
  text
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const event = block.match(/^event: (.*)$/m)[1]
      return { event, data: JSON.parse(block.match(/^data: (.*)$/m)[1]) }
    })

const toError = (error) => ({ code: error.code ?? 'unknown' })

test('events are sent as they happen and the stream ends with state', async () => {
  const res = streamResponse({
    work: async (send) => {
      send('progress', { label: 'Lecture…' })
      return { type: 'state', data: { version: 'v' } }
    },
    toError,
  })
  assert.equal(res.headers.get('content-type'), 'text/event-stream')
  assert.deepEqual(parse(await res.text()), [
    { event: 'progress', data: { label: 'Lecture…' } },
    { event: 'state', data: { version: 'v' } },
  ])
})

test('a ping is sent at the interval while the work goes on', async () => {
  const res = streamResponse({
    work: async () => {
      await sleep(110)
      return { type: 'state', data: {} }
    },
    toError,
    pingMs: 20,
  })
  const events = parse(await res.text())
  assert.ok(events.filter(({ event }) => event === 'ping').length >= 3)
  assert.equal(events.at(-1).event, 'state')
})

test('continue ends the stream', async () => {
  const res = streamResponse({ work: async () => ({ type: 'continue', data: {} }), toError })
  assert.deepEqual(parse(await res.text()), [{ event: 'continue', data: {} }])
})

test('an error ends the stream with an error event', async () => {
  const res = streamResponse({
    work: async () => {
      throw Object.assign(new Error('x'), { code: 'model' })
    },
    toError,
  })
  assert.deepEqual(parse(await res.text()), [{ event: 'error', data: { code: 'model' } }])
})

test('when the client goes away, the work goes on to its end', async () => {
  let finished = false
  const res = streamResponse({
    work: async (send) => {
      await sleep(40)
      send('progress', { label: 'after' })
      finished = true
      return { type: 'state', data: {} }
    },
    toError,
    pingMs: 10,
  })
  const reader = res.body.getReader()
  await reader.read()
  await reader.cancel()
  await sleep(100)
  assert.equal(finished, true)
})

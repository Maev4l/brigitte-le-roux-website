import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../lib/app.mjs'

test('health answers ok', async () => {
  const res = await createApp({}).request('/api/health')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true })
})

test('a verifier that fails answers 500 unknown and logs without the message', async () => {
  const entries = []
  const verify = async () => { throw new Error('secret keys unreachable') }
  const res = await createApp({ verify, log: (entry) => entries.push(entry) }).request('/api/state', { headers: { 'x-session': 'token' } })
  assert.equal(res.status, 500)
  assert.deepEqual(await res.json(), { code: 'unknown' })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].code, 'unknown')
  assert.equal(entries[0].class, 'Error')
  assert.ok(!JSON.stringify(entries[0]).includes('secret'))
})

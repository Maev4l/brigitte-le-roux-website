import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeUsage } from '../../lib/store/usage.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'

const setup = (start, limit = 100) => {
  let t = new Date(start).getTime()
  const now = () => new Date(t)
  const bucket = makeFakeBucket({ now })
  return { usage: makeUsage({ bucket, now, limit }), set: (iso) => { t = new Date(iso).getTime() }, bucket }
}

test('R5: message 100 is accepted, 101 is refused', async () => {
  const { usage } = setup('2026-12-21T10:00:00Z')
  for (let i = 1; i <= 100; i += 1) assert.equal(await usage.take(), true, `message ${i}`)
  assert.equal(await usage.take(), false)
})

test('the limit is a setting', async () => {
  const { usage } = setup('2026-12-21T10:00:00Z', 2)
  assert.deepEqual([await usage.take(), await usage.take(), await usage.take()], [true, true, false])
})

test('the next day in Europe/Paris starts at 0', async () => {
  const { usage, set } = setup('2026-12-21T10:00:00Z', 1)
  assert.equal(await usage.take(), true)
  assert.equal(await usage.take(), false)
  set('2026-12-21T22:59:00Z')
  assert.equal(await usage.take(), false)
  set('2026-12-21T23:00:00Z')
  assert.equal(await usage.take(), true)
})

test('the day changes at Paris midnight across both clock changes', async () => {
  for (const [before, after] of [
    ['2027-03-27T22:59:00Z', '2027-03-27T23:00:00Z'],
    ['2027-06-30T21:59:00Z', '2027-06-30T22:00:00Z'],
    ['2027-10-30T21:59:00Z', '2027-10-30T22:00:00Z'],
    ['2027-10-31T22:59:00Z', '2027-10-31T23:00:00Z'],
  ]) {
    const { usage, set } = setup(before, 1)
    assert.equal(await usage.take(), true)
    assert.equal(await usage.take(), false)
    set(after)
    assert.equal(await usage.take(), true, after)
  }
})

test('concurrent takes never exceed the limit', async () => {
  const { usage } = setup('2026-12-21T10:00:00Z', 3)
  const results = await Promise.all(Array.from({ length: 3 }, () => usage.take()))
  assert.deepEqual(results, [true, true, true])
  assert.equal(await usage.take(), false)
})

test('reached tells whether the limit is used up, without taking a message', async () => {
  const { usage, set } = setup('2026-12-21T10:00:00Z', 2)
  assert.equal(await usage.reached(), false)
  await usage.take()
  assert.equal(await usage.reached(), false)
  await usage.take()
  assert.equal(await usage.reached(), true)
  assert.equal(await usage.reached(), true)
  set('2026-12-21T23:00:00Z')
  assert.equal(await usage.reached(), false)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeSettings } from '../../lib/store/settings.mjs'
import { makeFakeBucket } from '../fakes/bucket.mjs'

const setup = () => {
  const bucket = makeFakeBucket()
  return { bucket, settings: makeSettings({ bucket }) }
}

test('a setting is kept in one file per account', async () => {
  const { bucket, settings } = setup()
  assert.deepEqual(await settings.write('user1', { enter: 'send' }), { enter: 'send' })
  assert.deepEqual(await settings.read('user1'), { enter: 'send' })
  assert.deepEqual(await settings.read('user2'), { enter: 'newline' })
  assert.deepEqual((await bucket.getJson('settings/user1.json')).value, { enter: 'send' })
})

test('the last choice wins', async () => {
  const { settings } = setup()
  await settings.write('user1', { enter: 'send' })
  await settings.write('user1', { enter: 'newline' })
  assert.deepEqual(await settings.read('user1'), { enter: 'newline' })
})

test('a stored value that is not known reads as the default', async () => {
  const { bucket, settings } = setup()
  for (const stored of [{ enter: 'x' }, {}, null]) {
    bucket.seed('settings/user1.json', stored)
    assert.deepEqual(await settings.read('user1'), { enter: 'newline' })
  }
})

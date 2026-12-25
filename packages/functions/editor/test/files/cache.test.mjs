import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCache } from '../../lib/files/cache.mjs'

const setup = () => {
  const sent = []
  const client = { send: async (command) => sent.push({ name: command.constructor.name, input: command.input }) }
  return { sent, cache: makeCache({ client, distributionId: 'D1' }) }
}

test('clears each file under every way its address is written', async () => {
  const { sent, cache } = setup()
  await cache.clear(['paper.pdf', 'MPs&Globalisation.xls'])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].name, 'CreateInvalidationCommand')
  assert.equal(sent[0].input.DistributionId, 'D1')
  assert.deepEqual(sent[0].input.InvalidationBatch.Paths, {
    Quantity: 3,
    Items: ['/data/paper.pdf', '/data/MPs&Globalisation.xls', '/data/MPs%26Globalisation.xls'],
  })
})

test('characters that would end a path are always encoded', async () => {
  const { sent, cache } = setup()
  await cache.clear(['a#b?.pdf'])
  assert.deepEqual(sent[0].input.InvalidationBatch.Paths.Items, ['/data/a%23b%3F.pdf'])
})

test('clearing the same files again is a new request', async () => {
  const { sent, cache } = setup()
  await cache.clear(['paper.pdf'])
  await cache.clear(['paper.pdf'])
  const [first, second] = sent.map((c) => c.input.InvalidationBatch.CallerReference)
  assert.ok(first && second)
  assert.notEqual(first, second)
})

test('nothing to clear sends nothing', async () => {
  const { sent, cache } = setup()
  await cache.clear([])
  assert.equal(sent.length, 0)
})

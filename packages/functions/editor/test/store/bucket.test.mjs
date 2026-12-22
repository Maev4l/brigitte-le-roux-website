import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBucket } from '../../lib/store/bucket.mjs'

const notFound = () => Object.assign(new Error('missing'), { name: 'NoSuchKey' })
const failed = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } })

const makeClient = (handler) => {
  const sent = []
  return { sent, send: async (command) => { sent.push(command); return handler(command) } }
}

test('getJson returns null for a missing key', async () => {
  const client = makeClient(() => { throw notFound() })
  const bucket = makeBucket({ client, name: 'b' })
  assert.equal(await bucket.getJson('state.json'), null)
})

test('getJson parses the body and returns the etag', async () => {
  const client = makeClient(() => ({ ETag: '"e1"', Body: { transformToString: async () => '{"a":1}' } }))
  const bucket = makeBucket({ client, name: 'b' })
  assert.deepEqual(await bucket.getJson('k'), { value: { a: 1 }, etag: '"e1"' })
})

test('putJson sends the conditions', async () => {
  const client = makeClient(() => ({ ETag: '"e2"' }))
  const bucket = makeBucket({ client, name: 'b' })
  await bucket.putJson('k', { a: 1 }, { ifMatch: '"e1"' })
  await bucket.putJson('k', { a: 1 }, { ifNoneMatch: '*' })
  assert.equal(client.sent[0].input.IfMatch, '"e1"')
  assert.equal(client.sent[1].input.IfNoneMatch, '*')
  assert.equal(client.sent[0].input.Bucket, 'b')
})

test('putJson turns a failed condition into a precondition error', async () => {
  for (const [name, status] of [['PreconditionFailed', 412], ['ConditionalRequestConflict', 409]]) {
    const client = makeClient(() => { throw failed(name, status) })
    const bucket = makeBucket({ client, name: 'b' })
    await assert.rejects(bucket.putJson('k', {}, { ifMatch: 'x' }), { code: 'precondition' })
  }
})

test('putJson treats a deleted object under If-Match as a precondition error, and not otherwise', async () => {
  const client = makeClient(() => { throw failed('NoSuchKey', 404) })
  const bucket = makeBucket({ client, name: 'b' })
  await assert.rejects(bucket.putJson('k', {}, { ifMatch: 'x' }), { code: 'precondition' })
  await assert.rejects(bucket.putJson('k', {}, { ifNoneMatch: '*' }), { name: 'NoSuchKey' })
})

test('list follows continuation tokens', async () => {
  let calls = 0
  const client = makeClient(() => {
    calls += 1
    return calls === 1
      ? { Contents: [{ Key: 'a', LastModified: new Date(0) }], NextContinuationToken: 't' }
      : { Contents: [{ Key: 'b', LastModified: new Date(1) }] }
  })
  const bucket = makeBucket({ client, name: 'b' })
  assert.deepEqual((await bucket.list('p')).map((o) => o.key), ['a', 'b'])
})

test('remove deletes in batches of 1000', async () => {
  const client = makeClient(() => ({}))
  const bucket = makeBucket({ client, name: 'b' })
  await bucket.remove(Array.from({ length: 1500 }, (_, i) => `k${i}`))
  assert.deepEqual(client.sent.map((c) => c.input.Delete.Objects.length), [1000, 500])
})

test('remove throws when S3 reports keys it could not delete', async () => {
  const client = makeClient(() => ({ Errors: [{ Key: 'secret/k1', Code: 'AccessDenied' }, { Key: 'secret/k2', Code: 'InternalError' }] }))
  const bucket = makeBucket({ client, name: 'b' })
  await assert.rejects(bucket.remove(['secret/k1', 'secret/k2']), (error) => {
    assert.match(error.message, /2/)
    assert.match(error.message, /AccessDenied/)
    assert.match(error.message, /InternalError/)
    assert.doesNotMatch(error.message, /secret/)
    return true
  })
})

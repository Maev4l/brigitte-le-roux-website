import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FetchError, JwksValidationError } from 'aws-jwt-verify/error'
import { makeVerifier } from '../../lib/http/session.mjs'
import { CLIENT, POOL, makeIssuer } from '../helpers/tokens.mjs'

const setup = () => {
  const issuer = makeIssuer()
  const verify = makeVerifier({ userPoolId: POOL, clientId: CLIENT, jwks: issuer.jwks, now: () => Date.now() })
  return { issuer, verify }
}
const rejected = async (verify, token) => assert.equal(await verify(token), null)

test('S9: a valid access token gives its claims', async () => {
  const { issuer, verify } = setup()
  assert.equal((await verify(issuer.token())).sub, 'user1')
})

test('S9: no token, an ID token, another pool or client, an expired or forged token are refused', async () => {
  const { issuer, verify } = setup()
  const now = Math.floor(Date.now() / 1000)
  await rejected(verify, undefined)
  await rejected(verify, 'not.a.token')
  await rejected(verify, issuer.token({ token_use: 'id', aud: CLIENT }))
  await rejected(verify, issuer.token({ client_id: 'other' }))
  await rejected(verify, issuer.token({ iss: 'https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_OTHER' }))
  await rejected(verify, issuer.token({ exp: now - 10, iat: now - 1000 }))
  await rejected(verify, issuer.forged())
})

test('S9: a sign-in more than 12 hours old is refused', async () => {
  const { issuer, verify } = setup()
  const now = Math.floor(Date.now() / 1000)
  await rejected(verify, issuer.token({ auth_time: now - 12 * 3600 - 5 }))
  assert.ok(await verify(issuer.token({ auth_time: now - 12 * 3600 + 60 })))
})

test('S9: a token without auth_time is refused', async () => {
  const { issuer, verify } = setup()
  await rejected(verify, issuer.token({ auth_time: undefined }))
})

test('S9: a failure to fetch the keys is raised, not taken for a bad session', async () => {
  const { issuer } = setup()
  const fetcher = { fetch: async (uri) => { throw new FetchError(uri, 'network down') } }
  const verify = makeVerifier({ userPoolId: POOL, clientId: CLIENT, fetcher })
  await assert.rejects(verify(issuer.token()), FetchError)
})

test('S9: keys that are not a valid JWKS are raised, not taken for a bad session', async () => {
  const { issuer } = setup()
  for (const body of ['not json', '{}', '{"keys": 1}']) {
    const fetcher = { fetch: async () => new TextEncoder().encode(body).buffer }
    const verify = makeVerifier({ userPoolId: POOL, clientId: CLIENT, fetcher })
    await assert.rejects(verify(issuer.token()), JwksValidationError, body)
  }
})

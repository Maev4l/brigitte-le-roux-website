import { test, expect, beforeEach } from 'vitest'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { makeCognitoAuth } from './cognito.js'

const tokens = {
  accessToken: { toString: () => 'a', payload: { exp: 9999999999, iat: 1, sub: 's', username: 'u', client_id: 'c', iss: 'i', jti: 'j', origin_jti: 'o', token_use: 'access', scope: '', auth_time: 1 } },
  idToken: { toString: () => 'i', payload: { exp: 9999999999, iat: 1, sub: 's', iss: 'i', aud: 'c', token_use: 'id', auth_time: 1 } },
  refreshToken: 'r',
  username: 'u',
  signInDetails: { loginId: 'u' },
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

test('tokens are kept in sessionStorage only, nothing in localStorage', async () => {
  makeCognitoAuth({ userPoolId: 'eu-west-3_pool', clientId: 'client', storage: sessionStorage })
  await cognitoUserPoolsTokenProvider.authTokenStore.storeTokens(tokens)
  expect(sessionStorage.length).toBeGreaterThan(0)
  expect(localStorage.length).toBe(0)
})

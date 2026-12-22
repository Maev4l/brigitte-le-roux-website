import { test, expect, vi, beforeEach, afterEach } from 'vitest'

const amplify = vi.hoisted(() => ({
  configure: vi.fn(),
  setKeyValueStorage: vi.fn(),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(async () => {}),
  fetchAuthSession: vi.fn(),
}))
vi.mock('aws-amplify', () => ({ Amplify: { configure: amplify.configure } }))
vi.mock('aws-amplify/auth/cognito', () => ({ cognitoUserPoolsTokenProvider: { setKeyValueStorage: amplify.setKeyValueStorage } }))
vi.mock('aws-amplify/auth', () => ({
  signIn: amplify.signIn,
  confirmSignIn: amplify.confirmSignIn,
  signOut: amplify.signOut,
  fetchAuthSession: amplify.fetchAuthSession,
}))

import { makeCognitoAuth } from './cognito.js'

const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn() }
const make = () => makeCognitoAuth({ userPoolId: 'eu-west-3_pool', clientId: 'client', storage })
const session = (access, exp = Math.floor(Date.now() / 1000) + 900) => ({
  tokens: { idToken: { toString: () => 'id-token' }, accessToken: { toString: () => access, payload: { exp } } },
})
const rejection = async (p) => p.then(() => null, (e) => e)

afterEach(() => vi.useRealTimers())

beforeEach(() => {
  vi.clearAllMocks()
  amplify.signOut.mockResolvedValue()
})

test('configures Amplify and keeps the tokens in the storage it is given', () => {
  make()
  expect(amplify.configure).toHaveBeenCalledWith({ Auth: { Cognito: { userPoolId: 'eu-west-3_pool', userPoolClientId: 'client' } } })
  expect(amplify.setKeyValueStorage).toHaveBeenCalledWith(storage)
})

test('signs out first, then signs in without choosing a flow', async () => {
  amplify.signIn.mockResolvedValue({ nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' } })
  const result = await make().signIn('a@b.fr', 'secret')
  expect(result).toEqual({ step: 'code' })
  expect(amplify.signOut.mock.invocationCallOrder[0]).toBeLessThan(amplify.signIn.mock.invocationCallOrder[0])
  expect(amplify.signIn).toHaveBeenCalledWith({ username: 'a@b.fr', password: 'secret' })
})

test('a failed sign-out does not stop the sign-in', async () => {
  amplify.signOut.mockRejectedValue(new Error('nothing'))
  amplify.signIn.mockResolvedValue({ nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' } })
  await expect(make().signIn('a@b.fr', 'x')).resolves.toEqual({ step: 'code' })
})

test('the first time, gives the link and the key of the phone', async () => {
  const getSetupUri = vi.fn(() => new URL('otpauth://totp/Site:a@b.fr?secret=ABCD'))
  amplify.signIn.mockResolvedValue({
    nextStep: { signInStep: 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP', totpSetupDetails: { sharedSecret: 'ABCD', getSetupUri } },
  })
  const result = await make().signIn('a@b.fr', 'x')
  expect(result).toEqual({ step: 'link-phone', uri: 'otpauth://totp/Site:a@b.fr?secret=ABCD', secret: 'ABCD' })
  expect(getSetupUri).toHaveBeenCalledWith('Mettre à jour mon site', 'a@b.fr')
})

test('a password that must be changed is "not ready"', async () => {
  amplify.signIn.mockResolvedValue({ nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED' } })
  expect(await rejection(make().signIn('a@b.fr', 'x'))).toEqual({ code: 'not-ready' })
})

test('confirm sends the code and finishes', async () => {
  amplify.confirmSignIn.mockResolvedValue({ isSignedIn: true, nextStep: { signInStep: 'DONE' } })
  amplify.fetchAuthSession.mockResolvedValue(session('jwt'))
  const auth = make()
  expect(await auth.confirm('123456')).toEqual({ step: 'done' })
  expect(amplify.confirmSignIn).toHaveBeenCalledWith({ challengeResponse: '123456' })
  expect(auth.token()).toBe('jwt')
})

test('errors are thrown as a code', async () => {
  amplify.signIn.mockRejectedValue(Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' }))
  expect(await rejection(make().signIn('a@b.fr', 'x'))).toEqual({ code: 'wrong-credentials' })
  amplify.confirmSignIn.mockRejectedValue(Object.assign(new Error('Invalid code'), { name: 'CodeMismatchException' }))
  expect(await rejection(make().confirm('000000'))).toEqual({ code: 'wrong-code' })
})

test('status tells whether a session exists, and token is null without one', async () => {
  const auth = make()
  amplify.fetchAuthSession.mockResolvedValue({ tokens: undefined })
  expect(await auth.status()).toBe('signed-out')
  expect(auth.token()).toBeNull()
  amplify.fetchAuthSession.mockResolvedValue(session('jwt'))
  expect(await auth.status()).toBe('signed-in')
  expect(auth.token()).toBe('jwt')
  amplify.fetchAuthSession.mockRejectedValue(new Error('x'))
  expect(await auth.status()).toBe('signed-out')
  expect(auth.token()).toBeNull()
})

test('signing out forgets the token', async () => {
  amplify.fetchAuthSession.mockResolvedValue(session('jwt'))
  const auth = make()
  await auth.status()
  await auth.signOut()
  expect(amplify.signOut).toHaveBeenCalled()
  expect(auth.token()).toBeNull()
})

test('an expiring token is replaced from the refresh token before it runs out', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValueOnce(session('old', now + 900))
  const auth = make()
  await auth.status()
  expect(auth.token()).toBe('old')
  amplify.fetchAuthSession.mockResolvedValue(session('new', now + 1800))
  await vi.advanceTimersByTimeAsync(900 * 1000)
  expect(auth.token()).toBe('new')
})

test('a refresh that cannot reach Cognito keeps the token while it lasts and is tried again', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValueOnce(session('old', now + 900))
  const auth = make()
  await auth.status()
  amplify.fetchAuthSession.mockRejectedValueOnce(Object.assign(new Error('offline'), { name: 'NetworkError' }))
  await vi.advanceTimersByTimeAsync(840 * 1000)
  expect(auth.token()).toBe('old')
  amplify.fetchAuthSession.mockResolvedValue(session('new', now + 1800))
  await vi.advanceTimersByTimeAsync(5 * 1000)
  expect(auth.token()).toBe('new')
})

test('a refresh that keeps failing forgets the token once it has run out', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValueOnce(session('old', now + 900))
  const auth = make()
  await auth.status()
  amplify.fetchAuthSession.mockRejectedValue(new Error('offline'))
  await vi.advanceTimersByTimeAsync(901 * 1000)
  expect(auth.token()).toBeNull()
  amplify.fetchAuthSession.mockClear()
  await vi.advanceTimersByTimeAsync(60 * 1000)
  expect(amplify.fetchAuthSession).not.toHaveBeenCalled()
})

test('a refresh that gives no tokens forgets the session at once', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValueOnce(session('old', now + 900))
  const auth = make()
  await auth.status()
  amplify.fetchAuthSession.mockResolvedValue({ tokens: undefined })
  await vi.advanceTimersByTimeAsync(840 * 1000)
  expect(auth.token()).toBeNull()
})

test('a refresh still waiting when she signs out does not bring the token back', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValueOnce(session('old', now + 900))
  const auth = make()
  await auth.status()
  let answer
  amplify.fetchAuthSession.mockImplementationOnce(() => new Promise((r) => { answer = r }))
  await vi.advanceTimersByTimeAsync(840 * 1000)
  await auth.signOut()
  answer(session('new', now + 1800))
  await vi.advanceTimersByTimeAsync(0)
  expect(auth.token()).toBeNull()
  amplify.fetchAuthSession.mockClear()
  await vi.advanceTimersByTimeAsync(2000 * 1000)
  expect(amplify.fetchAuthSession).not.toHaveBeenCalled()
})

test('a finished sign-in without a token is a failure, not a signed-in page', async () => {
  amplify.confirmSignIn.mockResolvedValue({ isSignedIn: true, nextStep: { signInStep: 'DONE' } })
  amplify.fetchAuthSession.mockResolvedValue({ tokens: undefined })
  expect(await rejection(make().confirm('123456'))).toEqual({ code: 'unknown' })
})

test('signing out stops the refresh', async () => {
  vi.useFakeTimers()
  const now = Math.floor(Date.now() / 1000)
  amplify.fetchAuthSession.mockResolvedValue(session('old', now + 900))
  const auth = make()
  await auth.status()
  await auth.signOut()
  amplify.fetchAuthSession.mockClear()
  await vi.advanceTimersByTimeAsync(2000 * 1000)
  expect(amplify.fetchAuthSession).not.toHaveBeenCalled()
})

import { Amplify } from 'aws-amplify'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { signIn, confirmSignIn, signOut, fetchAuthSession } from 'aws-amplify/auth'
import { classify } from './messages.js'

const REFRESH_MARGIN_MS = 60_000
const MIN_WAIT_MS = 5_000
const APP_NAME = 'Mettre à jour mon site'

export const makeCognitoAuth = ({ userPoolId, clientId, storage }) => {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId: clientId } } })
  // Tokens live in the tab's storage only: closing the page ends the session.
  cognitoUserPoolsTokenProvider.setKeyValueStorage(storage)

  let accessToken = null
  let timer = null
  // Bumped by forget(): a refresh that was already waiting must not bring a token back.
  let generation = 0

  const forget = () => {
    generation += 1
    clearTimeout(timer)
    accessToken = null
  }

  const toStep = (result, email) => {
    const next = result.nextStep ?? {}
    switch (next.signInStep) {
      case 'DONE':
        return { step: 'done' }
      case 'CONFIRM_SIGN_IN_WITH_TOTP_CODE':
        return { step: 'code' }
      case 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP': {
        const { sharedSecret, getSetupUri } = next.totpSetupDetails
        return { step: 'link-phone', uri: getSetupUri(APP_NAME, email).toString(), secret: sharedSecret }
      }
      default:
        throw { code: 'not-ready' }
    }
  }

  // token() is synchronous, so the cached token is renewed before it expires.
  const remember = async (forceRefresh = false) => {
    const mine = generation
    const session = await fetchAuthSession({ forceRefresh })
    if (mine !== generation) return null
    const access = session.tokens?.accessToken
    accessToken = access?.toString() ?? null
    const exp = access?.payload?.exp
    clearTimeout(timer)
    if (accessToken && exp) {
      const wait = Math.max(exp * 1000 - Date.now() - REFRESH_MARGIN_MS, MIN_WAIT_MS)
      timer = setTimeout(() => refresh(exp), wait)
    }
    return accessToken
  }

  // Amplify gives no tokens when the session is really over, and throws when it could not
  // ask (offline): then the current token is kept while it lasts, and the refresh tried again.
  const refresh = async (exp) => {
    const mine = generation
    try {
      await remember(true)
    } catch {
      if (mine !== generation) return
      if (Date.now() >= exp * 1000) return forget()
      clearTimeout(timer)
      timer = setTimeout(() => refresh(exp), MIN_WAIT_MS)
    }
  }

  const guard = async (run) => {
    try {
      const result = await run()
      // Signed in, but without a token every call would fail as if the session had ended.
      if (result.step === 'done' && !(await remember())) throw { code: 'unknown' }
      return result
    } catch (error) {
      throw error?.code && !error.name ? error : { code: classify(error) }
    }
  }

  return {
    status: async () => {
      try {
        return (await remember()) ? 'signed-in' : 'signed-out'
      } catch {
        forget()
        return 'signed-out'
      }
    },
    // Amplify refuses a second sign-in while a session exists.
    signIn: (email, password) =>
      guard(async () => {
        await signOut().catch(() => {})
        forget()
        return toStep(await signIn({ username: email, password }), email)
      }),
    confirm: (code) => guard(async () => toStep(await confirmSignIn({ challengeResponse: code }))),
    signOut: async () => {
      forget()
      await signOut()
    },
    token: () => accessToken,
  }
}

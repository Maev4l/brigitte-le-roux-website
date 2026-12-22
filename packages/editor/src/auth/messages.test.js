import { test, expect } from 'vitest'
import { classify, messageFor } from './messages.js'

const err = (name, message = '') => Object.assign(new Error(message), { name })

test('tells apart the uses of one Cognito exception by its message', () => {
  expect(classify(err('NotAuthorizedException', 'Incorrect username or password.'))).toBe('wrong-credentials')
  expect(classify(err('UserNotFoundException', 'User does not exist.'))).toBe('wrong-credentials')
  expect(classify(err('NotAuthorizedException', 'Password attempts exceeded'))).toBe('too-many')
  expect(classify(err('NotAuthorizedException', 'Invalid session for the user, session is expired.'))).toBe('timed-out')
  expect(classify(err('NotAuthorizedException', 'Invalid session for the user.'))).toBe('timed-out')
})

test('classifies the code and network errors', () => {
  expect(classify(err('CodeMismatchException', 'Invalid code received for user'))).toBe('wrong-code')
  expect(classify(err('ExpiredCodeException'))).toBe('wrong-code')
  expect(classify(err('EnableSoftwareTokenMFAException', 'Code mismatch'))).toBe('wrong-code')
  expect(classify(err('LimitExceededException'))).toBe('too-many')
  expect(classify(err('TooManyRequestsException'))).toBe('too-many')
  expect(classify(err('NetworkError', 'Network error'))).toBe('offline')
  expect(classify(new TypeError('Failed to fetch'))).toBe('offline')
})

test("Amplify's own checks say which field is empty, and a lost sign-in state starts again", () => {
  expect(classify(err('EmptySignInUsername'))).toBe('empty-email')
  expect(classify(err('EmptySignInPassword'))).toBe('empty-password')
  expect(classify(err('EmptyChallengeResponse'))).toBe('empty-code')
  expect(classify(err('SignInException'))).toBe('timed-out')
  expect(messageFor('empty-email')).toBe('Entrez votre adresse e-mail.')
  expect(messageFor('empty-password')).toBe('Entrez votre mot de passe.')
  expect(messageFor('empty-code')).toBe("Entrez le code à 6 chiffres que montre l'application.")
})

test('an unknown error is a generic one', () => {
  expect(classify(err('Whatever'))).toBe('unknown')
  expect(classify(undefined)).toBe('unknown')
})

test('the messages say what to do', () => {
  expect(messageFor('wrong-credentials')).toBe("L'adresse ou le mot de passe n'est pas le bon. Vérifiez-les et réessayez.")
  expect(messageFor('wrong-code')).toBe(
    "Ce code n'est pas le bon, ou il n'est plus valable. Attendez que l'application en affiche un nouveau, puis entrez-le.",
  )
  expect(messageFor('too-many')).toBe("Trop d'essais. Attendez un quart d'heure, puis réessayez.")
  expect(messageFor('timed-out')).toBe("Le temps est écoulé. Recommencez, s'il vous plaît.")
  expect(messageFor('offline')).toBe('La connexion à Internet semble coupée. Vérifiez-la et réessayez.')
  expect(messageFor('not-ready')).toBe("Votre compte n'est pas encore prêt. Contactez le responsable du site.")
  expect(messageFor('unknown')).toMatch(/réessayez/i)
})

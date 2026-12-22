// Cognito answers a wrong password, the lockout and an ended sign-in session with one
// exception; only its message tells them apart, so all of that reading is here.
export const classify = (error) => {
  const name = error?.name ?? ''
  const message = String(error?.message ?? '')
  if (name === 'NetworkError' || (error instanceof TypeError && /fetch|network/i.test(message))) return 'offline'
  if (name === 'NotAuthorizedException') {
    if (/attempts exceeded/i.test(message)) return 'too-many'
    if (/session/i.test(message)) return 'timed-out'
    return 'wrong-credentials'
  }
  if (name === 'UserNotFoundException') return 'wrong-credentials'
  // Amplify's own checks: an empty field, or a code sent after the sign-in state was lost.
  if (name === 'EmptySignInUsername') return 'empty-email'
  if (name === 'EmptySignInPassword') return 'empty-password'
  if (name === 'EmptyChallengeResponse') return 'empty-code'
  if (name === 'SignInException') return 'timed-out'
  if (['CodeMismatchException', 'ExpiredCodeException', 'EnableSoftwareTokenMFAException'].includes(name)) return 'wrong-code'
  if (['LimitExceededException', 'TooManyRequestsException', 'TooManyFailedAttemptsException'].includes(name)) return 'too-many'
  return 'unknown'
}

const texts = {
  'wrong-credentials': "L'adresse ou le mot de passe n'est pas le bon. Vérifiez-les et réessayez.",
  'wrong-code':
    "Ce code n'est pas le bon, ou il n'est plus valable. Attendez que l'application en affiche un nouveau, puis entrez-le.",
  'too-many': "Trop d'essais. Attendez un quart d'heure, puis réessayez.",
  'timed-out': "Le temps est écoulé. Recommencez, s'il vous plaît.",
  offline: 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.',
  'not-ready': "Votre compte n'est pas encore prêt. Contactez le responsable du site.",
  'empty-email': 'Entrez votre adresse e-mail.',
  'empty-password': 'Entrez votre mot de passe.',
  'empty-code': "Entrez le code à 6 chiffres que montre l'application.",
  unknown: "La connexion n'a pas abouti. Réessayez dans un instant.",
}

export const messageFor = (code) => texts[code] ?? texts.unknown

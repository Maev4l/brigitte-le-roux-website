import { CognitoJwtVerifier } from 'aws-jwt-verify'
import { FetchError, JwksNotAvailableInCacheError, JwksValidationError, JwtBaseError } from 'aws-jwt-verify/error'
import { SimpleJwksCache } from 'aws-jwt-verify/jwk'

const MAX_SESSION_SECONDS = 12 * 3600
// Faults of the pool's keys or of fetching them, not of the token.
const KEY_FAULTS = [FetchError, JwksNotAvailableInCacheError, JwksValidationError]

// Returns the claims of a valid access token of this pool and client, or null.
// `jwks` and `fetcher` are only given by tests; otherwise the keys of the pool are fetched.
// Only errors about the token give null: a failure to get the keys is raised.
export const makeVerifier = ({ userPoolId, clientId, jwks, fetcher, now = () => Date.now() }) => {
  const verifier = CognitoJwtVerifier.create(
    { userPoolId, clientId, tokenUse: 'access' },
    fetcher ? { jwksCache: new SimpleJwksCache({ fetcher }) } : undefined,
  )
  if (jwks) verifier.cacheJwks(jwks)
  return async (token) => {
    if (!token) return null
    try {
      const claims = await verifier.verify(token)
      const signedIn = Number(claims.auth_time)
      if (!Number.isFinite(signedIn) || now() / 1000 - signedIn > MAX_SESSION_SECONDS) return null
      return claims
    } catch (error) {
      if (error instanceof JwtBaseError && !KEY_FAULTS.some((fault) => error instanceof fault)) return null
      throw error
    }
  }
}

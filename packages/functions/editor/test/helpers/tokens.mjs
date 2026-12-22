import { createSign, generateKeyPairSync } from 'node:crypto'

export const REGION = 'eu-central-1'
export const POOL = `${REGION}_POOL1`
export const CLIENT = 'client1'
export const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${POOL}`

const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')

// Tokens signed with a key made here; the verifier gets the public half.
export const makeIssuer = () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }
  const sign = (claims, key = privateKey) => {
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })
    const body = b64(claims)
    const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key).toString('base64url')
    return `${head}.${body}.${signature}`
  }
  const token = (overrides = {}, nowSeconds = Math.floor(Date.now() / 1000)) =>
    sign({
      sub: 'user1',
      iss: ISSUER,
      client_id: CLIENT,
      token_use: 'access',
      scope: 'aws.cognito.signin.user.admin',
      auth_time: nowSeconds - 60,
      iat: nowSeconds - 60,
      exp: nowSeconds + 900,
      jti: 'j1',
      ...overrides,
    })
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  return { jwks, token, forged: (overrides = {}) => sign(JSON.parse(Buffer.from(token(overrides).split('.')[1], 'base64url')), stranger) }
}

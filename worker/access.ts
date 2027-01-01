import { createRemoteJWKSet, jwtVerify, customFetch } from 'jose'

export interface Access {
  HOST?: string
  TEAM?: string
  AUDIENCE?: string
  EMAIL?: string
}

const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

export async function allowed(request: Request, env: Access) {
  const { HOST, TEAM, AUDIENCE, EMAIL } = env
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (
    !token ||
    token.length > 16384 ||
    !HOST ||
    !TEAM ||
    !AUDIENCE ||
    !EMAIL ||
    !/^[a-z\d-]+$/.test(TEAM) ||
    new URL(request.url).origin !== 'https://' + HOST
  )
    return false
  const issuer = 'https://' + TEAM + '.cloudflareaccess.com'
  let resolve = keys.get(issuer)
  if (!resolve) {
    resolve = createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'), {
      [customFetch]: (url, options) => fetch(url, { ...options, redirect: 'manual' }),
    })
    keys.set(issuer, resolve)
  }
  try {
    const { payload } = await jwtVerify(token, resolve, {
      issuer,
      audience: AUDIENCE,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'email'],
    })
    return (
      payload.type === 'app' &&
      typeof payload.email === 'string' &&
      payload.email.toLowerCase() === EMAIL.toLowerCase() &&
      !!payload.sub
    )
  } catch {
    return false
  }
}

import { importPKCS8, SignJWT } from 'jose'

export interface AppleCredentials {
  APPLE_KEY?: string
  APPLE_KEY_ID?: string
  APPLE_ISSUER?: string
}

/** Use the dedicated Sales and Reports team key only in scheduled jobs. */
export async function appleToken(env: AppleCredentials, scope?: string[]): Promise<string> {
  const { APPLE_KEY, APPLE_KEY_ID, APPLE_ISSUER } = env
  if (!APPLE_KEY || !APPLE_KEY_ID || !APPLE_ISSUER) throw new Error('Missing reporting key')
  const key = await importPKCS8(APPLE_KEY.trim().replace(/\\n/g, '\n'), 'ES256')
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: 'ES256', kid: APPLE_KEY_ID, typ: 'JWT' })
    .setIssuer(APPLE_ISSUER)
    .setAudience('appstoreconnect-v1')
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(key)
}

import { Buffer } from 'node:buffer'
import type { Activity, App } from '../shared/model'
import { appleRoot, check, verifier } from './event-signature'

type Bindings = { DB: D1Database; APPS?: string }
type Claims = Record<string, unknown>
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })
const maxBytes = 96 * 1024

async function readBody(request: Request) {
  check(Number(request.headers.get('content-length')) <= maxBytes && request.body)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new Error('Body too large')
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')).signedPayload as unknown
}

function eventKind(type: string, subtype: unknown, transaction: Claims): Activity['kind'] {
  if (transaction.inAppOwnershipType === 'FAMILY_SHARED') return 'other'
  switch (type) {
    case 'ONE_TIME_CHARGE':
      return 'purchase'
    case 'DID_RENEW':
      return 'renewal'
    case 'SUBSCRIBED':
      return 'subscription'
    case 'REFUND':
      return 'refund'
    case 'EXPIRED':
      return 'expiry'
    case 'DID_CHANGE_RENEWAL_STATUS':
      if (subtype === 'AUTO_RENEW_DISABLED') return 'cancellation'
  }
  return 'other'
}

function eventReason(type: string, subtype: unknown, transaction: Claims) {
  if (transaction.inAppOwnershipType === 'FAMILY_SHARED') return 'Family Sharing'
  if (subtype === 'AUTO_RENEW_ENABLED') return 'Auto-renewal enabled'
  if (subtype === 'AUTO_RENEW_DISABLED') return 'Auto-renewal disabled'
  switch (type) {
    case 'TEST':
      return 'Test notification'
    case 'DID_FAIL_TO_RENEW':
      return 'Renewal failed'
    case 'DID_CHANGE_RENEWAL_PREF':
      return 'Plan change'
    case 'REVOKE':
      return 'Access revoked'
    default: {
      const phrase = [type, subtype].filter(Boolean).join(' · ').replaceAll('_', ' ').toLowerCase()
      return phrase[0].toUpperCase() + phrase.slice(1)
    }
  }
}

async function parse(token: unknown, apps: App[], verify: ReturnType<typeof verifier>) {
  const {
    signedDate,
    version,
    notificationType: type,
    subtype,
    notificationUUID: uuid,
    data,
  } = await verify(token)
  check(version === '2.0' && signedDate >= Date.now() - 10 * 86_400_000)
  check(typeof uuid === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(uuid))
  check(typeof type === 'string' && /^[A-Z_]{1,80}$/.test(type))
  check(subtype === undefined || (typeof subtype === 'string' && /^[A-Z_]{1,80}$/.test(subtype)))
  // Ignore administrative summaries and external-purchase tokens.
  if (!data) return null
  const { environment, appAppleId, bundleId, signedTransactionInfo, signedRenewalInfo } =
    data as Claims
  check(
    environment === 'Production' &&
      Number.isSafeInteger(appAppleId) &&
      typeof bundleId === 'string',
  )
  const app = apps.find((item) => item.id === String(appAppleId) && item.bundle === bundleId)
  check(app)

  const transaction: Claims =
    signedTransactionInfo === undefined ? {} : await verify(signedTransactionInfo)
  if (signedTransactionInfo !== undefined) {
    check(transaction.environment === environment && transaction.bundleId === bundleId)
  }
  if (signedRenewalInfo !== undefined) {
    const renewal = await verify(signedRenewalInfo)
    check(renewal.environment === environment)
    if (transaction.originalTransactionId && renewal.originalTransactionId) {
      check(transaction.originalTransactionId === renewal.originalTransactionId)
    }
  }

  const kind = eventKind(type, subtype, transaction)
  const charge = kind === 'purchase' || kind === 'renewal' || kind === 'subscription'
  const { purchaseDate, revocationDate, expiresDate, productId, storefront, price, currency } =
    transaction
  const time = charge
    ? purchaseDate
    : kind === 'refund'
      ? revocationDate
      : kind === 'expiry'
        ? expiresDate
        : undefined
  const timestamp = time ?? signedDate
  check(
    typeof timestamp === 'number' &&
      Number.isSafeInteger(timestamp) &&
      timestamp > 0 &&
      timestamp <= signedDate + 60_000,
  )
  const product = typeof productId === 'string' ? productId.slice(0, 100) : ''
  const reason = eventReason(type, subtype, transaction)
  const activity: Activity = {
    app: app.id,
    at: new Date(timestamp).toISOString(),
    kind,
    detail: kind === 'other' ? [reason, product].filter(Boolean).join(' · ') : product || reason,
    ...(!time && { signedTime: true }),
  }
  if (typeof storefront === 'string' && /^[A-Z]{3}$/.test(storefront)) activity.country = storefront
  if (
    charge &&
    !transaction.multiSeatInfo &&
    typeof price === 'number' &&
    Number.isSafeInteger(price) &&
    price >= 0 &&
    typeof currency === 'string' &&
    /^[A-Z]{3}$/.test(currency)
  ) {
    activity.amount = price / 1000
    activity.currency = currency
  }
  return { uuid, day: pacific.format(timestamp), activity }
}

function reply(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function notificationHandler(fingerprint: string) {
  const verify = verifier(fingerprint)
  return async (request: Request, env: Bindings) => {
    if (request.method !== 'POST') return reply(405)
    let apps: App[]
    try {
      apps = JSON.parse(env.APPS ?? '[]')
      if (!Array.isArray(apps) || !apps.length) return reply(503)
    } catch {
      return reply(503)
    }

    let event
    try {
      event = await parse(await readBody(request), apps, verify)
    } catch {
      return reply(400)
    }
    if (!event) return reply(204)
    try {
      const { uuid, day, activity } = event
      await env.DB.prepare(
        'INSERT INTO events(notification, day, at, activity) VALUES (?, ?, ?, ?) ON CONFLICT(notification) DO NOTHING',
      )
        .bind(uuid, day, activity.at, JSON.stringify(activity))
        .run()
      return reply(204)
    } catch {
      return reply(503)
    }
  }
}

export const receive = notificationHandler(appleRoot)

export async function readEvents(
  db: D1Database,
  from: string,
  to: string,
  apps?: App[],
): Promise<Activity[]> {
  const filter = JSON.stringify(apps?.map((app) => app.id) ?? null)
  const rows = await db
    .prepare(
      `SELECT activity FROM events WHERE day BETWEEN ? AND ?
    AND (? = 'null' OR json_extract(activity, '$.app') IN (SELECT value FROM json_each(?)))
    ORDER BY day DESC, at DESC LIMIT 500`,
    )
    .bind(from, to, filter, filter)
    .all<{ activity: string }>()
  return rows.results.map((row) => JSON.parse(row.activity))
}

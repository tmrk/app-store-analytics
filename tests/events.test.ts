import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { databaseFor } from './database'
import test from 'node:test'
import { notificationHandler, readEvents, receive } from '../worker/events'
import { signer } from './event-signing'

const { app, token, claims, transaction, fingerprint } = signer()
const { data } = claims
const accept = notificationHandler(fingerprint)
const request = (signedPayload: string) =>
  new Request('https://example.test/notifications', {
    method: 'POST',
    body: JSON.stringify({ signedPayload }),
  })

function setup() {
  return { ...databaseFor('0002_events'), APPS: JSON.stringify([app]) }
}

test('retries are idempotent and only selected fields reach storage', async (t) => {
  const env = setup()
  const message = token(claims)
  t.mock.method(Date, 'now', () => transaction.purchaseDate + 7 * 86_400_000)
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await accept(request(message), env)).status, 204)
  }
  assert.deepEqual(await readEvents(env.DB, '2000', '2100'), [
    {
      app: app.id,
      at: new Date(transaction.purchaseDate).toISOString(),
      kind: 'renewal',
      detail: 'Monthly',
      amount: 2.5,
      currency: 'GBP',
      country: 'GBR',
    },
  ])
  assert.deepEqual(await readEvents(env.DB, '2000', '2100', []), [])
  env.sqlite.close()
  assert.equal((await accept(request(message), env)).status, 503)
})

test('expected identities and signatures are mandatory', async () => {
  const env = setup()
  assert.equal((await receive(request(token(claims)), env)).status, 400)
  const [header, payload, signature] = token(claims).split('.')
  const corrupt = [header, payload, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join(
    '.',
  )
  const altered = (fields: object) => token({ ...claims, data: { ...data, ...fields } })
  for (const invalid of [
    '',
    'x'.repeat(100_000),
    corrupt,
    token(claims, true),
    token({ ...claims, signedDate: Date.now() + 120_000 }),
    token({ ...claims, signedDate: 1 }),
    token({ ...claims, version: '1.0' }),
    altered({ environment: 'Sandbox' }),
    altered({ bundleId: 'example.other' }),
    altered({ appAppleId: 2 }),
    altered({ signedTransactionInfo: corrupt }),
    altered({ signedRenewalInfo: corrupt }),
    altered({ signedTransactionInfo: token({ ...transaction, bundleId: 'example.other' }) }),
    altered({
      signedRenewalInfo: token({ environment: 'Production', originalTransactionId: 'unrelated' }),
    }),
  ]) {
    assert.equal((await accept(request(invalid), env)).status, 400)
  }
  assert.deepEqual(await readEvents(env.DB, '2000', '2100'), [])
  env.sqlite.close()
})

test('Apple signing time and transaction time remain distinct, including around midnight in California', async () => {
  const env = setup()
  const send = async (notificationType: string, fields: object, subtype?: string) => {
    const message = token({
      ...claims,
      notificationUUID: randomUUID(),
      notificationType,
      subtype,
      data: { ...data, signedTransactionInfo: token({ ...transaction, ...fields }) },
    })
    assert.equal((await accept(request(message), env)).status, 204)
  }
  await send('DID_CHANGE_RENEWAL_STATUS', {}, 'AUTO_RENEW_DISABLED')
  await send('REFUND', { revocationDate: Date.parse('2023-07-07T06:59:59Z') })
  await send('ONE_TIME_CHARGE', { purchaseDate: Date.parse('2023-07-07T07:00:00Z') })
  await send('SUBSCRIBED', { inAppOwnershipType: 'FAMILY_SHARED' })
  const events = await readEvents(env.DB, '2000', '2100')
  const cancellation = events.find((e) => e.kind === 'cancellation')
  assert.equal(cancellation?.signedTime, true)
  assert.equal(cancellation?.amount, undefined)
  assert.equal(events.find((e) => e.detail.includes('Family Sharing'))?.kind, 'other')
  const [refund] = await readEvents(env.DB, '2023-07-06', '2023-07-06')
  assert.equal(refund.kind, 'refund')
  assert.equal(refund.amount, undefined)
  assert.equal(events.at(-2)?.kind, 'purchase')
  env.sqlite.close()
})

test('notifications outside the retry window expire even if the original signature is valid', async (t) => {
  const env = setup()
  const message = token(claims)
  t.mock.method(Date, 'now', () => transaction.purchaseDate + 11 * 86_400_000)
  assert.equal((await accept(request(message), env)).status, 400)
  env.sqlite.close()
})

test('an Apple test notification has no transaction and no amount', async () => {
  const env = setup()
  const { environment, appAppleId, bundleId } = data
  const message = token({
    ...claims,
    notificationType: 'TEST',
    data: { environment, appAppleId, bundleId },
  })
  assert.equal((await accept(request(message), env)).status, 204)
  const [event] = await readEvents(env.DB, '2000', '2100')
  assert.equal(event.detail, 'Test notification')
  assert.equal(event.kind, 'other')
  assert.equal(event.amount, undefined)
  env.sqlite.close()
})

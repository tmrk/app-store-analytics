import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT, exportJWK } from 'jose'
import dashboard from '../worker/dashboard'
import inbox from '../worker/inbox'
import { databaseFor } from './database'

const origin = 'https://dashboard.example.org'
const issuer = 'https://example.cloudflareaccess.com'
const paths = [
  '/',
  '/api/report',
  '/api/events',
  '/assets/main.js',
  '/manifest.webmanifest',
  '/icon-192.png',
]
const config = {
  HOST: 'dashboard.example.org',
  TEAM: 'example',
  AUDIENCE: 'test-app',
  EMAIL: 'reader@example.org',
  DB: databaseFor('0001_sales', '0002_events', '0003_analytics', '0004_rates', '0005_apps').DB,
  MODE: 'demo',
  ASSETS: { fetch: async () => new Response('asset') } as unknown as Fetcher,
}
const req = (path: string, token = '', host = origin) =>
  new Request(host + path, { headers: { 'Cf-Access-Jwt-Assertion': token } })
test('no configuration, cookie or email header alone can grant access', async () => {
  for (const path of paths) {
    const request = new Request(origin + path, {
      headers: {
        Cookie: 'CF_Authorization=test',
        'Cf-Access-Authenticated-User-Email': config.EMAIL,
      },
    })
    for (const env of [config, { ...config, EMAIL: undefined }]) {
      const res = await dashboard.fetch(request, env)
      assert.equal(res.status, 403)
      assert.equal(await res.text(), '')
      assert.match(res.headers.get('Cache-Control')!, /no-store/)
    }
  }
})
test('only a current application token for this exact host and address can reach the dashboard', async (t) => {
  const key = await generateKeyPair('RS256')
  const jwk = await exportJWK(key.publicKey)
  const lookups = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, issuer + '/cdn-cgi/access/certs')
    return Response.json({ keys: [{ ...jwk, kid: 'one' }] })
  })
  const sign = (overrides: Record<string, unknown> = {}) =>
    new SignJWT({
      email: config.EMAIL,
      type: 'app',
      iss: issuer,
      aud: [config.AUDIENCE],
      sub: 'test',
      exp: Math.floor(Date.now() / 1000) + 600,
      ...overrides,
    })
      .setIssuedAt()
      .setProtectedHeader({ alg: 'RS256', kid: 'one' })
      .sign(key.privateKey)
  const token = await sign()
  for (const claim of [
    { email: 'other@example.org' },
    { aud: ['wrong'] },
    { iss: 'https://example.org' },
    { exp: 1 },
    { type: 'org' },
    { sub: '' },
  ]) {
    const invalid = await sign(claim)
    for (const path of paths)
      assert.equal((await dashboard.fetch(req(path, invalid), config)).status, 403)
  }
  for (const path of paths) {
    assert.equal(
      (await dashboard.fetch(req(path, token, 'https://preview.example.org'), config)).status,
      403,
    )
    const result = await dashboard.fetch(req(path, token), config)
    assert.equal(result.status, 200)
    assert.match(result.headers.get('Cache-Control')!, /no-store/)
    assert.match(result.headers.get('Content-Security-Policy')!, /frame-ancestors 'none'/)
  }
  assert.equal(lookups.mock.callCount(), 1)
  assert.equal((await dashboard.fetch(req('/notifications', token), config)).status, 404)
  const live = {
    ...config,
    MODE: 'live',
    APPS: JSON.stringify([{ id: '1', name: 'Example', bundle: 'org.example.test', sku: 'hidden' }]),
  }
  for (const query of ['', '?from=2025-01-01&to=2025-02-01', '?from=2025-02-29&to=2025-03-01']) {
    assert.equal((await dashboard.fetch(req('/api/report' + query, token), live)).status, 400)
  }
  const response = await dashboard.fetch(
    req('/api/report?from=2025-01-01&to=2025-01-31', token),
    live,
  )
  assert.equal(response.status, 200)
  assert.doesNotMatch(await response.text(), /hidden|bundle|sku/)
  const open = await dashboard.fetch(req('/api/report?from=2025-01-01&to=2025-01-31', token), {
    ...live,
    APPS: '[]',
  })
  assert.deepEqual(((await open.json()) as { apps: unknown }).apps, [])
})
test('the notification Worker has no dashboard or report endpoint', async () => {
  for (const path of paths) {
    assert.equal(
      (await inbox.fetch(req(path), { DB: config.DB, INBOX_HOST: config.HOST })).status,
      404,
    )
  }
  assert.equal((await inbox.fetch(req('/notifications'), { DB: config.DB })).status, 404)
})

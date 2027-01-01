import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'

export async function smoke(directory) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const key = await exportJWK(publicKey)
  const issuer = 'https://example.cloudflareaccess.com'
  const email = 'reader@example.org'
  const jwt = await new SignJWT({ type: 'app', email })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .setSubject('reader')
    .setAudience('test')
    .setIssuer(issuer)
    .sign(privateKey)
  const host = 'dashboard.example.org'
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: '2026-09-01',
      compatibilityFlags: ['nodejs_compat'],
      modules: true,
      script: readFileSync(join(directory, 'dashboard.js'), 'utf8'),
      d1Databases: ['DB'],
      bindings: {
        EMAIL: email,
        HOST: host,
        TEAM: 'example',
        AUDIENCE: 'test',
        MODE: 'live',
        APPS: JSON.stringify([
          { id: '1', name: 'Sample', sku: 'test', bundle: 'org.example.sample' },
        ]),
      },
      serviceBindings: { ASSETS: () => new Response('private asset') },
      outboundService: (req) => {
        assert.equal(req.url, issuer + '/cdn-cgi/access/certs')
        return Response.json({ keys: [{ ...key, kid: 'test' }] })
      },
    }),
  )
  try {
    const db = await runtime.getD1Database('DB')
    for (const name of readdirSync('migrations').sort()) {
      const sql = readFileSync('migrations/' + name, 'utf8')
        .replace(/^--.*$/gm, '')
        .replaceAll('\n', ' ')
        .replaceAll(';', ';\n')
        .trim()
      await db.exec(sql)
    }
    for (const path of [
      '/',
      '/manifest.webmanifest',
      '/api/events?from=2025-01-01&to=2025-01-02',
      '/api/report?from=2025-01-01&to=2025-01-02',
    ]) {
      const url = 'https://' + host + path
      assert.equal((await runtime.dispatchFetch(url)).status, 403)
      const response = await runtime.dispatchFetch(url, {
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      })
      assert.equal(response.status, 200)
      if (path.includes('report'))
        assert.deepEqual((await response.json()).apps, [{ id: '1', name: 'Sample' }])
      assert.match(response.headers.get('Cache-Control'), /no-store/)
    }
  } finally {
    await runtime.dispose()
  }
}

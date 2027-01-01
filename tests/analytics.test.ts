import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { databaseFor } from './database'
import test, { type TestContext } from 'node:test'
import { gzipSync } from 'node:zlib'
import { decodeJwt } from 'jose'
import { readAnalytics, syncAnalytics } from '../worker/analytics'

const app = { id: '1', name: 'Example', sku: 'demo', bundle: 'org.example.demo', request: 'sample' }
const day = '2025-01-01'
const impression = 'Date\tApp Apple Identifier\tEvent\tCounts\tUnique Counts\r\n'
const files = [
  impression + day + '\t1\tImpression\t7\t2\r\n' + day + '\t1\tTap\t4\t2\r\n',
  impression + day + '\t1\tImpression\t5\t3\n2025-01-02\t1\tPage view\t8\t3\n',
  'Download Type\tDate\tCounts\tApp Apple Identifier\nFirst-time download\t' +
    day +
    '\t3\t1\nRedownload\t' +
    day +
    '\t5\t1',
]

function setup(t: TestContext) {
  const { sqlite, DB } = databaseFor('0003_analytics')
  t.after(() => sqlite.close())
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const env = {
    DB,
    APPS: JSON.stringify([app]),
    APPLE_KEY_ID: 'test',
    APPLE_ISSUER: 'test',
    APPLE_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
  }
  let now = Date.now()
  t.mock.method(Date, 'now', () => ++now)
  const fixtures = new Map<string, Buffer>()
  const jobs = new Map<
    string,
    { id: string; attributes: { processingDate: string; granularity: string } }[]
  >()
  const parts = new Map<
    string,
    { id: string; attributes: { url: string; checksum: string; sizeInBytes: number } }[]
  >()
  function publish(report: string, id: string, date: string, texts: string[]) {
    jobs.set(report, [
      ...(jobs.get(report) ?? []),
      { id, attributes: { processingDate: date, granularity: 'DAILY' } },
    ])
    const segments = texts.map((text, i) => {
      const url = 'https://example.s3.us-west-2.amazonaws.com/' + id + '/' + i + '?private'
      const bytes = gzipSync(text)
      fixtures.set(url, bytes)
      return {
        id: String(i),
        attributes: {
          url,
          checksum: createHash('md5').update(bytes).digest('hex'),
          sizeInBytes: bytes.length,
        },
      }
    })
    parts.set(id, segments)
    return segments
  }
  const requests: { url: URL; headers: Headers; redirect?: RequestRedirect }[] = []
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    const url = new URL(input)
    requests.push({ url, headers: new Headers(init.headers), redirect: init.redirect })
    const [, , api, id] = url.pathname.split('/')
    if (api === 'analyticsReportRequests') {
      if (!url.searchParams.has('cursor'))
        return Response.json({
          links: { next: 'https://example.org/ignored?cursor=more' },
          data: [
            { id: 'views', attributes: { name: 'App Store Discovery and Engagement Standard' } },
          ],
        })
      return Response.json({
        data: [{ id: 'downloads', attributes: { name: 'App Store Downloads Standard' } }],
      })
    }
    if (api === 'analyticsReports') return Response.json({ data: jobs.get(id) ?? [] })
    if (api === 'analyticsReportInstances') return Response.json({ data: parts.get(id) })
    return new Response(new Uint8Array(fixtures.get(url.href)!))
  })
  const sync = () => syncAnalytics(env)
  const read = () => readAnalytics(DB, day, '2025-01-02', [app])
  return { sync, read, publish, requests, env, advance: () => (now += 7 * 3600_000) }
}

test('joins separate daily reports, checks all segments and keeps missing dates distinct from zero', async (t) => {
  const { sync, read, publish, requests, env } = setup(t)
  publish('views', 'v1', '2025-01-03', files.slice(0, 2))
  publish('downloads', 'd1', '2025-01-04', [files[2]])
  await sync()
  assert.deepEqual((await read()).rows, [
    { day, app: '1', impressions: 12, downloads: null },
    { day: '2025-01-02', app: '1', impressions: 0, downloads: null },
  ])
  await sync()
  assert.equal((await read()).rows[0].downloads, 3)
  assert.deepEqual((await readAnalytics(env.DB, day, day, [{ ...app, id: '2' }])).rows, [])
  assert.deepEqual(
    (await readAnalytics(env.DB, day, day, [{ ...app, request: undefined }])).rows,
    [],
  )
  await sync()
  assert.equal(requests.filter((r) => r.url.hostname.startsWith('example.')).length, 3)
  for (const { url, headers, redirect } of requests) {
    assert.equal(redirect, 'manual')
    if (url.hostname === 'api.appstoreconnect.apple.com') {
      const token = headers.get('Authorization')!.slice(7)
      url.searchParams.delete('cursor')
      url.searchParams.delete('limit')
      assert.deepEqual(decodeJwt(token).scope, ['GET ' + url.pathname + url.search])
    } else {
      assert.equal(url.hostname, 'example.s3.us-west-2.amazonaws.com')
      assert.equal(headers.has('Authorization'), false)
    }
  }
})

test('applies newer corrections once and prevents an older backfill from replacing them', async (t) => {
  const { sync, read, publish } = setup(t)
  publish('views', 'old', '2025-01-03', [files[0]])
  publish('views', 'new', '2025-01-04', [files[1]])
  await sync()
  assert.equal((await read()).rows[0].impressions, 5)
  await sync()
  await sync()
  assert.equal((await read()).rows[0].impressions, 5)
  publish('views', 'corrected', '2025-02-01', [files[0]])
  await sync()
  await sync()
  assert.equal((await read()).rows[0].impressions, 7)
})

test('rejects a corrupt second segment without publishing the first and retries later', async (t) => {
  const { sync, read, publish, advance } = setup(t)
  const segments = publish('views', 'v1', '2025-01-03', files.slice(0, 2))
  const part = segments[1].attributes
  const checksum = part.checksum
  part.checksum = 'bad'
  await sync()
  assert.deepEqual((await read()).rows, [])
  assert.match((await read()).status, /failed/)
  part.checksum = checksum
  await sync()
  await sync()
  assert.deepEqual((await read()).rows, [])
  advance()
  await sync()
  await sync()
  assert.equal((await read()).rows[0].impressions, 12)
})

test('blocks untrusted URLs before fetching and refuses rows belonging to another app', async (t) => {
  const { sync, read, publish, requests } = setup(t)
  const segments = publish('views', 'v1', '2025-01-03', [files[1]])
  segments[0].attributes.url = 'https://example.org/private'
  publish('downloads', 'd1', '2025-01-04', [files[2].replace('\t1\n', '\t2\n')])
  await sync()
  assert.equal(requests.length, 4)
  assert.match((await read()).status, /failed/)
  await sync()
  assert.deepEqual((await read()).rows, [])
  assert.match((await read()).status, /failed/)
  assert.doesNotMatch((await read()).status, /private/)
})

test('skips apps without a request and rejects malformed request identifiers', async (t) => {
  const { sync, env, requests } = setup(t)
  env.APPS = JSON.stringify([{ ...app, request: undefined }])
  await sync()
  env.APPS = JSON.stringify([{ ...app, request: '../other' }])
  await sync()
  assert.equal(requests.length, 0)
})

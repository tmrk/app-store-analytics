import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { jwtVerify } from 'jose'
import { databaseFor } from './database'
import { parseSales } from '../worker/sales-report'
import { readSales, sync } from '../worker/sales'

const apps = [
  { id: '1', name: 'Sample', sku: 'demo', bundle: 'example.one' },
  { id: '2', name: 'Second', sku: 'other', bundle: 'example.two' },
]
const day = '2026-03-08'
const header = [
  'SKU',
  'Product Type Identifier',
  'Apple Identifier',
  'Parent Identifier',
  'Country Code',
  'Currency of Proceeds',
  'Units',
  'Customer Price',
  'Developer Proceeds',
  'Subscription',
  'CMB',
  'Begin Date',
  'End Date',
].join('\t')

function report(...lines: string[]) {
  return (
    '\uFEFF' +
    header +
    '\r\n' +
    lines.map((line) => line.replaceAll('|', '\t') + '\t03/08/2026\t03/08/2026\r\n').join('')
  )
}

test('daily sales preserve territory and proceeds currency, including credits and trials', () => {
  const { rows, partial } = parseSales(
    report(
      'demo|1F|1||GB|GBP|5|.99|.70||',
      'demo|3F|1||GB|GBP|6|0|0||',
      'demo|7F|1||GB|GBP|300|0|0||',
      'coins|IA3|9|demo|GB|GBP|60|0|0||',
      'coins|IA1|9|demo|GB|GBP|-2|-.99|.70||',
      'demo|1F|1||GB|GBP|-1|-.99|.70||CMB-C',
      'annual|IAY|8|demo|GB|GBP|7|0|0|New|',
      'annual|IAY|8|demo|GB|GBP|2|2.99|2.10|Renew|',
      'other|F1|2||GB|EUR|3|0|0||',
      'unlisted|1|3||GB|GBP|8|0|0||',
      'unlisted|IA1|9|unknown|GB|GBP|1|3.99|2.79||',
      'demo|1|1||US|USD|8|0|0||',
      'demo|1|1||GB|EUR|4|0|0||',
    ),
    day,
    apps,
  )
  assert.equal(partial, false)
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], {
    app: '1',
    day,
    country: 'GB',
    currency: 'GBP',
    downloads: 5,
    redownloads: 6,
    refunds: 2,
    subscriptions: 7,
    renewals: 2,
    purchases: 7,
    proceeds: 5.6,
  })
  assert.equal(rows[1].app, '2')
  assert.equal(rows[1].downloads, 3)
  assert.equal(rows[2].country, 'US')
  assert.equal(rows[3].currency, 'EUR')
})

test('incomplete files and wrong dates fail without producing partial totals', () => {
  const text = report('demo|1F|1||GB|GBP|4|.99|.70||')
  assert.throws(() => parseSales(text, '2026-03-09', apps))
  assert.throws(() => parseSales(text + 'broken', day, apps))
  assert.throws(() => parseSales(text.replace('4', 'NaN'), day, apps))
  assert.throws(() => parseSales(text.replace('SKU', 'missing'), day, apps))
  assert.throws(() => parseSales(text.replace('demo', 'another'), day, apps))
  assert.deepEqual(parseSales(report('demo|1F|1||GB|GBP|0|-.99|.70||'), day, apps), {
    partial: true,
    rows: [],
  })
  assert.deepEqual(parseSales(report(), day, apps), { partial: false, rows: [] })
})

function database() {
  const { sqlite, DB } = databaseFor('0001_sales')
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const env = {
    DB,
    APPS: JSON.stringify(apps),
    APPLE_VENDOR: 'example',
    APPLE_ISSUER: 'test',
    APPLE_KEY_ID: 'fixture',
    APPLE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }
  return { sqlite, env, publicKey }
}

test('a scoped request replaces one complete Pacific day and keeps prior data on errors', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env, publicKey } = database()
  t.after(() => sqlite.close())
  let response = new Response(gzipSync(report('demo|1F|1||GB|GBP|4|.99|.70||')))
  const requests = t.mock.method(globalThis, 'fetch', async () => response)
  const read = () => readSales(env.DB, day, day, apps)
  const repeat = async (result: Response) => {
    sqlite.exec('UPDATE sales_reports SET due = 0')
    response = result
    await sync(env)
    return read()
  }
  await sync(env)
  const [url, options] = requests.mock.calls[0].arguments as [
    URL,
    { headers: Record<string, string>; redirect: string },
  ]
  assert.equal(url.origin, 'https://api.appstoreconnect.apple.com')
  assert.equal(url.pathname, '/v1/salesReports')
  assert.equal(url.searchParams.get('filter[reportDate]'), day)
  assert.equal(url.searchParams.get('filter[version]'), '1_0')
  assert.equal(options.redirect, 'manual')
  const token = options.headers.Authorization.slice(7)
  const { payload } = await jwtVerify(token, publicKey, {
    algorithms: ['ES256'],
    issuer: 'test',
    audience: 'appstoreconnect-v1',
    currentDate: new Date(Date.now()),
  })
  assert.equal(payload.exp! - payload.iat!, 300)
  assert.deepEqual(payload.scope, ['GET ' + url.pathname + url.search])
  assert.equal((await read()).rows[0].downloads, 4)
  const corrected = await repeat(new Response(report('demo|1F|1||US|USD|6|.99|.70||')))
  assert.equal(corrected.rows.length, 1)
  assert.equal(corrected.rows[0].downloads, 6)
  assert.equal(corrected.rows[0].country, 'US')
  const unavailable = await repeat(new Response(null, { status: 404 }))
  assert.match(unavailable.status, /last known figures/)
  assert.deepEqual(unavailable.rows, corrected.rows)
  const invalid = await repeat(new Response('invalid'))
  assert.match(invalid.status, /could not be read/)
  assert.deepEqual(invalid.rows, corrected.rows)
  const empty = await repeat(new Response(report()))
  assert.deepEqual(empty.dates, [day])
  assert.deepEqual(empty.rows, [])
  assert.deepEqual((await readSales(env.DB, day, day, [apps[0]])).dates, [])
})

test('unavailable days stay unknown and throttling pauses the backfill', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  const statuses = [404, 429]
  const requests = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: statuses.shift() }),
  )
  await sync(env)
  await sync(env)
  await sync(env)
  assert.equal(requests.mock.calls.length, 2)
  const [url] = requests.mock.calls[1].arguments as [URL]
  assert.equal(url.searchParams.get('filter[reportDate]'), '2026-03-07')
  const result = await readSales(env.DB, '2026-03-07', day, apps)
  assert.deepEqual(result.dates, [])
  assert.match(result.status, /limited/)
})

test('overlapping jobs reserve distinct dates and credentials stay on the reporting endpoint', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  const requests = t.mock.method(globalThis, 'fetch', async () =>
    Response.redirect('https://example.org/'),
  )
  await Promise.all([sync(env), sync(env)])
  assert.equal(requests.mock.calls.length, 2)
  const dates = requests.mock.calls.map((call) => {
    const [url] = call.arguments as [URL]
    assert.equal(url.origin, 'https://api.appstoreconnect.apple.com')
    return url.searchParams.get('filter[reportDate]')
  })
  assert.deepEqual(dates.sort(), ['2026-03-07', day])
  assert.deepEqual((await readSales(env.DB, '2026-03-07', day, apps)).dates, [])
})

test('an invalid key pauses work without sending a request or returning private details', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  const requests = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 401 }),
  )
  await sync({ ...env, APPLE_KEY: 'invalid test input' })
  await sync(env)
  assert.equal(requests.mock.calls.length, 0)
  const data = await readSales(env.DB, day, day, apps)
  assert.match(data.status, /Sales and Reports/)
  assert.doesNotMatch(JSON.stringify(data), /invalid test input/)
})

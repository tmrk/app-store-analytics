import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { jwtVerify } from 'jose'
import { databaseFor } from './database'
import { parseSales } from '../worker/sales-report'
import importer from '../worker/importer'
import { configured, firstSale, foundApps, readSales, requested, sync } from '../worker/sales'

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
  'Title',
  'Customer Currency',
].join('\t')

function report(...lines: string[]) {
  return (
    '\uFEFF' +
    header +
    '\r\n' +
    lines
      .map((line) => {
        const [sku, , , , , currency] = line.split('|')
        return [...line.split('|'), '03/08/2026', '03/08/2026', sku, currency].join('\t') + '\r\n'
      })
      .join('')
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
  assert.equal(rows.length, 6)
  assert.deepEqual(rows[0], {
    app: '1',
    day,
    product: '',
    country: 'GB',
    currency: 'GBP',
    charged: 'GBP',
    downloads: 5,
    redownloads: 6,
    refunds: 0,
    subscriptions: 0,
    renewals: 0,
    purchases: 5,
    paid: 3.96,
    proceeds: 2.8,
  })
  // Each product keeps its own count, customer price and proceeds.
  const [, coins, annual, second, american, euro] = rows
  assert.deepEqual(
    [coins.product, coins.refunds, coins.paid, coins.proceeds],
    ['coins', 2, -1.98, -1.4],
  )
  assert.deepEqual([annual.product, annual.purchases, annual.subscriptions], ['annual', 2, 7])
  assert.deepEqual([annual.renewals, annual.paid, annual.proceeds], [2, 5.98, 4.2])
  assert.equal(second.app, '2')
  assert.equal(second.downloads, 3)
  assert.equal(american.country, 'US')
  assert.equal(euro.currency, 'EUR')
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
    found: [],
  })
  assert.deepEqual(parseSales(report(), day, apps), { partial: false, rows: [], found: [] })
})

test('without a list, apps come from the report and purchases join their parent by SKU', () => {
  const text = report(
    'demo|1F|1| |GB|GBP|4|0|0| | ',
    'other|7F|2| |GB|GBP|9|0|0| | ',
    'pack|1-B|5| |GB|GBP|1|9.99|7| | ',
    'coins|IA1|9|demo|GB|GBP|1|.99|.70| | ',
    'extra|IA1|8|absent|GB|GBP|1|1.99|1.40| | ',
  )
  const { rows, found } = parseSales(text, day)
  assert.deepEqual(found, [
    { sku: 'demo', id: '1', name: 'demo' },
    { sku: 'other', id: '2', name: 'other' },
  ])
  assert.deepEqual(
    rows.map((r) => [r.app, r.product, r.downloads, r.proceeds]),
    [
      ['demo', '', 4, 0],
      ['demo', 'coins', 0, 0.7],
      ['absent', 'extra', 0, 1.4],
    ],
  )
  // Blank columns filled with a space count as empty for a configured list too.
  assert.equal(parseSales(text, day, apps).rows[0].downloads, 4)
  assert.equal(configured('[]'), undefined)
  assert.equal(configured(), undefined)
})

function database() {
  const { sqlite, DB } = databaseFor('0001_sales', '0004_rates', '0005_apps')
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

test('the newest report names each app, and older imports leave that name alone', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  const open = { ...env, APPS: '[]' }
  const lines = (name: string, date: string) =>
    report('demo|1F|1||GB|GBP|4|.99|.70||')
      .replaceAll('03/08/2026', date)
      .replace('\tdemo\tGBP', '\t' + name + '\tGBP')
  const files = [lines('New name', '03/08/2026'), lines('Old name', '03/07/2026')]
  t.mock.method(globalThis, 'fetch', async () => new Response(files.shift()))
  await sync(open)
  await sync(open)
  assert.deepEqual(await foundApps(env.DB), [{ id: 'demo', name: 'New name' }])
  const { rows, dates } = await readSales(env.DB, '2026-03-07', day)
  assert.deepEqual(dates, ['2026-03-07', day])
  assert.deepEqual(
    rows.map((r) => r.app),
    ['demo', 'demo'],
  )
  assert.equal(await firstSale(env.DB), '2026-03-07')
  assert.deepEqual((await readSales(env.DB, day, day, apps)).dates, [])
})

test('the first import runs every minute and later checks every ten', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-10T02:00:00Z'))
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  const requests = t.mock.method(globalThis, 'fetch', async () => new Response(report()))
  const run = (minute = '01') =>
    importer.scheduled(
      {
        cron: '* * * * *',
        scheduledTime: Date.parse('2026-03-10T02:' + minute + ':00Z'),
      } as ScheduledController,
      env,
    )
  await run()
  assert.equal(requests.mock.callCount(), 1)
  assert.equal(await requested(env.DB, apps), 1)
  assert.equal(await requested(env.DB), 0)
  sqlite.exec(`WITH RECURSIVE days(day, n) AS (
      SELECT date('2026-03-07'), 2 UNION ALL SELECT date(day, '-1 day'), n + 1 FROM days WHERE n < 365
    ) INSERT INTO sales_reports SELECT d.day, s.portfolio, '[]', 0, 0, 'ready' FROM days d, sales_reports s`)
  assert.equal(await requested(env.DB, apps), 365)
  await run()
  await run('02')
  assert.equal(requests.mock.callCount(), 1)
  await run('10')
  assert.match(String(requests.mock.calls[1].arguments[0]), /salesReports/)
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

test('a day without sales counts as zero once Apple has had time to publish', async (t) => {
  let now = Date.parse('2026-03-10T02:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  let detail = 'There were no sales for the date specified.'
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ errors: [{ code: 'NOT_FOUND', detail }] }, { status: 404 }),
  )
  const read = () => readSales(env.DB, day, day, apps)
  await sync(env)
  assert.deepEqual((await read()).dates, [])
  // Ask for the same day again once it is three days old.
  now += 2 * 86400_000
  const again = async () => {
    sqlite.exec("UPDATE sales_reports SET due = 9e12 WHERE day <> '" + day + "'")
    sqlite.exec("UPDATE sales_reports SET due = 0 WHERE day = '" + day + "'")
    for (const later of ['2026-03-09', '2026-03-10'])
      sqlite
        .prepare(
          "INSERT OR REPLACE INTO sales_reports SELECT ?, portfolio, NULL, 0, 9e12, 'missing' FROM sales_reports WHERE day = ?",
        )
        .run(later, day)
    await sync(env)
  }
  detail = 'Report is not available yet.'
  await again()
  assert.deepEqual((await read()).dates, [])
  detail = 'There were no sales for the date specified.'
  await again()
  const result = await read()
  assert.deepEqual([result.dates, result.rows], [[day], []])
  assert.equal(await firstSale(env.DB, apps), undefined)
})

test('the importer waits for a key before claiming any work', async (t) => {
  const { sqlite, env } = database()
  t.after(() => sqlite.close())
  await sync({ ...env, APPLE_KEY: undefined })
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM sales_reports').get()!.n, 0)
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

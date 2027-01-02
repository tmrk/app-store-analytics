import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import type { App, Daily } from '../shared/model'
import { today as pacificDate } from '../shared/dates'
import { appleToken, type AppleCredentials } from './apple'
import { parseSales } from './sales-report'

interface SalesEnv extends AppleCredentials {
  DB: D1Database
  APPLE_VENDOR?: string
  APPS?: string
}

/** Apple answers 404 both for a day without sales and for a report it has yet to publish. */
async function withoutSales(response: Response) {
  if (Number(response.headers.get('Content-Length')) > 16384) return false
  const text = (await response.text()).slice(0, 16384)
  return /\bno sales\b/i.test(text)
}

const hour = 3600
const maxBytes = 8 * 1024 * 1024

/** An empty list means every app found in the reports. */
export function configured(list?: string): App[] | undefined {
  const apps = JSON.parse(list || '[]')
  if (!Array.isArray(apps)) throw new Error('Check the configured apps')
  return apps.length ? apps : undefined
}

function portfolio(apps?: App[]) {
  if (!apps) return 'every app'
  const identities = apps.map(({ id, sku }) => JSON.stringify([id, sku])).sort()
  return createHash('sha256').update(JSON.stringify(identities)).digest('hex')
}

// Reserve one day before doing any work. A timeout then leaves other dates eligible.
// Use whole Pacific dates so that the spring and autumn clock changes cost no days.
const claim = `
  WITH RECURSIVE calendar(day, age) AS (
    SELECT date(?1, '-1 day'), 1
    UNION ALL SELECT date(day, '-1 day'), age+1 FROM calendar WHERE age < 365
  )
  INSERT INTO sales_reports(day, portfolio, attempted, due, state)
    SELECT c.day, ?2, ?3, ?3 + 3600, 'pending'
    FROM calendar c LEFT JOIN sales_reports s ON s.day = c.day
    WHERE (s.day IS NULL OR s.portfolio <> ?2 OR s.due <= ?3)
      AND NOT EXISTS (
        SELECT 1 FROM sales_reports
        WHERE portfolio = ?2 AND state IN ('limited', 'denied') AND due > ?3
      )
    ORDER BY c.day DESC LIMIT 1
  ON CONFLICT(day) DO UPDATE SET
    summary = CASE WHEN portfolio = excluded.portfolio THEN summary END,
    portfolio = excluded.portfolio, attempted = excluded.attempted,
    due = excluded.due, state = excluded.state
  RETURNING day`

function reportUrl(day: string, vendor: string) {
  const url = new URL('https://api.appstoreconnect.apple.com/v1/salesReports')
  url.search = new URLSearchParams({
    'filter[reportType]': 'SALES',
    'filter[reportSubType]': 'SUMMARY',
    'filter[frequency]': 'DAILY',
    'filter[version]': '1_0',
    'filter[vendorNumber]': vendor,
    'filter[reportDate]': day,
  }).toString()
  return url
}

async function unpack(response: Response) {
  if (!response.body || Number(response.headers.get('Content-Length')) > maxBytes) {
    throw new Error('Missing or oversized sales report')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new Error('Oversized sales report')
    }
    chunks.push(value)
  }
  const bytes = Buffer.concat(chunks, size)
  const data =
    bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes, { maxOutputLength: maxBytes }) : bytes
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}

export async function sync(env: SalesEnv) {
  if (!env.APPLE_KEY || !env.APPLE_VENDOR) return
  const apps = configured(env.APPS)
  const now = Math.floor(Date.now() / 1000)
  const today = pacificDate(new Date(now * 1000))
  const catalogue = portfolio(apps)
  const job = await env.DB.prepare(claim).bind(today, catalogue, now).first<{ day: string }>()
  if (!job) return
  const { day } = job
  const age = (Date.parse(today) - Date.parse(day)) / 86400000
  const url = reportUrl(day, env.APPLE_VENDOR)

  async function finish(state: string, delay: number, summary: string | null = null) {
    await env.DB.prepare(
      `
      UPDATE sales_reports SET state = ?, due = ?, summary = coalesce(?, summary)
      WHERE day = ? AND attempted = ? AND portfolio = ?
    `,
    )
      .bind(state, now + delay, summary, day, now, catalogue)
      .run()
  }

  let state = 'denied'
  try {
    const token = await appleToken(env, ['GET ' + url.pathname + url.search])
    state = 'unavailable'
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/a-gzip' },
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    })
    // Apple can give the same reply before a report is ready, so wait for two days.
    if (response.status === 404 && age > 2 && (await withoutSales(response)))
      return finish('ready', (age <= 7 ? 24 : 720) * hour, '[]')
    if (response.status !== 200) {
      if (!response.bodyUsed) await response.body?.cancel()
      if (response.status === 404)
        return finish('missing', (age <= 2 ? 2 : age <= 7 ? 24 : 336) * hour)
      if (response.status === 429) {
        const retry = Number(response.headers.get('Retry-After'))
        return finish('limited', Number.isFinite(retry) ? Math.max(hour, retry) : hour)
      }
      if ([401, 403].includes(response.status)) return finish('denied', hour)
      return finish('unavailable', 6 * hour)
    }

    state = 'invalid'
    const result = parseSales(await unpack(response), day, apps)
    const summary = JSON.stringify(result.rows)
    if (summary.length > 1900000) throw new Error('Summary exceeds the supported size')
    // The import runs backwards, so the newest report decides the name.
    if (result.found.length)
      await env.DB.prepare(
        `
        INSERT INTO apps(sku, id, name, day)
          SELECT value->>'sku', value->>'id', value->>'name', ?2 FROM json_each(?1) WHERE true
        ON CONFLICT(sku) DO UPDATE SET id = excluded.id, name = excluded.name, day = excluded.day
          WHERE excluded.day >= apps.day
      `,
      )
        .bind(JSON.stringify(result.found), day)
        .run()
    await finish(result.partial ? 'partial' : 'ready', (age <= 7 ? 24 : 720) * hour, summary)
  } catch {
    // Upstream errors can include credentials. Record only the failed stage.
    await finish(state, state === 'denied' ? hour : 6 * hour)
  }
}

/** The import works backwards, so the oldest day is the last to be requested. Reads one row. */
export async function importing(db: D1Database, apps?: App[]) {
  const row = await db
    .prepare(
      "SELECT 1 AS found FROM sales_reports WHERE day = date(?, '-364 days') AND portfolio = ?",
    )
    .bind(pacificDate(new Date(Date.now())), portfolio(apps))
    .first()
  return !row
}

/** Count the days requested so far, out of the 365 that Apple keeps. */
export async function requested(db: D1Database, apps?: App[]) {
  const row = await db
    .prepare(
      "SELECT count(*) AS days FROM sales_reports WHERE portfolio = ? AND day >= date(?, '-365 days')",
    )
    .bind(portfolio(apps), pacificDate(new Date(Date.now())))
    .first<{ days: number }>()
  return row?.days ?? 0
}

const warnings: Record<string, string> = {
  denied: 'Check the Sales and Reports key and vendor number.',
  limited: 'Apple has limited requests. The import will resume automatically.',
  invalid: 'A report could not be read. Check the app SKUs and report format.',
  unavailable: 'A report failed to download. The import will retry automatically.',
  partial: 'Proceeds exclude adjustments with zero units.',
}

/** Find the first day with any activity, ignoring empty reports from before launch. */
export async function firstSale(db: D1Database, apps?: App[]) {
  const row = await db
    .prepare("SELECT min(day) AS day FROM sales_reports WHERE portfolio = ? AND summary <> '[]'")
    .bind(portfolio(apps))
    .first<{ day: string | null }>()
  return row?.day ?? undefined
}

/** List the apps found so far. A purchase can arrive before its app has been named. */
export async function foundApps(db: D1Database) {
  const { results } = await db
    .prepare('SELECT sku AS id, name FROM apps ORDER BY name, sku')
    .all<{ id: string; name: string }>()
  return results
}

export async function readSales(db: D1Database, from: string, to: string, apps?: App[]) {
  const { results } = await db
    .prepare(
      `
    SELECT day, summary, state FROM sales_reports
    WHERE day BETWEEN ? AND ? AND portfolio = ? ORDER BY day
  `,
    )
    .bind(from, to, portfolio(apps))
    .all<{ day: string; summary: string | null; state: string }>()
  const rows: Daily[] = []
  const dates: string[] = []
  let warning = ''
  for (const result of results) {
    if (result.state === 'missing' && result.summary !== null) {
      warning = 'A previously imported report is unavailable. Showing its last known figures.'
    } else if (warnings[result.state]) warning = warnings[result.state]
    if (result.summary === null) continue
    dates.push(result.day)
    rows.push(...JSON.parse(result.summary))
  }
  const latest = dates.at(-1)
  const status =
    warning ||
    (latest ? 'Latest report dated ' + latest + ' PT' : 'No reports available for these dates yet.')
  return { rows, dates, status }
}

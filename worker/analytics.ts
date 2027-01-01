import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import type { App, Engagement } from '../shared/model'
import { appleToken, type AppleCredentials } from './apple'

interface Env extends AppleCredentials {
  DB: D1Database
  APPS?: string
}

const reports = {
  impressions: 'App Store Discovery and Engagement Standard',
  downloads: 'App Store Downloads Standard',
}

type Metric = keyof typeof reports
interface Segment {
  checksum: string
  sizeInBytes: number
  url: string
}
interface Instance {
  granularity: string
  processingDate: string
}
interface Resource<T> {
  id: string
  attributes: T
}

function identifier(id: string) {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('Invalid report ID')
  return id
}

function checkDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(day).toISOString().slice(0, 10) !== day)
    throw new Error('Invalid report date')
}

class AccessError extends Error {}

async function list<T>(env: Env, path: string): Promise<Resource<T>[]> {
  const url = new URL('https://api.appstoreconnect.apple.com/v1/' + path)
  url.search = url.searchParams.toString()
  const token = await appleToken(env, ['GET ' + url.pathname + url.search])
  url.searchParams.set('limit', '200')
  const rows: Resource<T>[] = []
  for (let page = 0; page < 5; page++) {
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    })
    if (response.status !== 200) {
      await response.body?.cancel()
      if (response.status === 401 || response.status === 403) throw new AccessError()
      throw new Error('Report request failed')
    }
    const { data, links } = (await response.json()) as {
      data: Resource<T>[]
      links?: { next?: string }
    }
    rows.push(...data)
    if (!links?.next) return rows
    // Only the cursor can change. Keep the token on the original Apple endpoint.
    const cursor = new URL(links.next).searchParams.get('cursor')
    if (!cursor) throw new Error('Missing cursor')
    url.searchParams.set('cursor', cursor)
  }
  throw new Error('Too many report pages')
}

async function download(segment: Segment) {
  const url = new URL(segment.url)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/(^|\.)(apple\.com|s3([.-][\w-]+)?\.amazonaws\.com)$/.test(url.hostname)
  )
    throw new Error('Invalid download URL')

  // The download URL itself grants access. Never forward the bearer token.
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
    headers: { 'Accept-Encoding': 'identity' },
  })
  if (response.status !== 200 || !response.body) throw new Error('Download failed')
  const bytes = new Uint8Array(segment.sizeInBytes)
  let length = 0
  for await (const chunk of response.body) {
    bytes.set(chunk, length)
    length += chunk.length
  }
  // Apple supplies an MD5 checksum of the compressed file for transfer integrity.
  if (
    length !== bytes.length ||
    createHash('md5').update(bytes).digest('hex') !== segment.checksum.toLowerCase()
  )
    throw new Error('Incomplete report segment')
  return new TextDecoder('utf-8', { fatal: true }).decode(
    gunzipSync(bytes, { maxOutputLength: 4 * 1024 * 1024 }),
  )
}

function accumulate(text: string, app: string, metric: Metric, totals: Map<string, number>) {
  const lines = text.split(/\r?\n/)
  const fields = lines[0].split('\t')
  function column(name: string) {
    const i = fields.indexOf(name)
    if (i < 0 || i !== fields.lastIndexOf(name)) throw new Error('Invalid report header')
    return i
  }
  const date = column('Date')
  const id = column('App Apple Identifier')
  const count = column('Counts')
  const type = column(metric === 'downloads' ? 'Download Type' : 'Event')
  const target = metric === 'downloads' ? 'first-time download' : 'impression'
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue
    const row = lines[i].split('\t')
    if (row.length !== fields.length || row[id] !== app || !/^\d+$/.test(row[count]))
      throw new Error('Invalid report row')
    const day = row[date]
    if (!totals.has(day)) checkDay(day)
    const value = row[type].toLowerCase() === target ? Number(row[count]) : 0
    const total = (totals.get(day) ?? 0) + value
    if (!Number.isSafeInteger(total)) throw new Error('Invalid report total')
    totals.set(day, total)
  }
}

async function importInstance(env: Env, app: string, metric: Metric, instance: Resource<Instance>) {
  const processed = instance.attributes.processingDate
  checkDay(processed)
  const segments = await list<Segment>(
    env,
    'analyticsReportInstances/' + identifier(instance.id) + '/segments',
  )
  if (
    !segments.length ||
    segments.length > 8 ||
    new Set(segments.map((s) => s.id)).size !== segments.length
  )
    throw new Error('Invalid segment list')
  const totals = new Map<string, number>()
  let remaining = 1024 * 1024
  for (const { attributes } of segments) {
    const size = attributes.sizeInBytes
    if (!Number.isSafeInteger(size) || size <= 0 || size > remaining)
      throw new Error('Invalid segment size')
    remaining -= size
    accumulate(await download(attributes), app, metric, totals)
  }

  // An instance can correct several days. Replace only dates it actually contains.
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO analytics_counts(day,app,metric,processed,total)
      SELECT key,?,?,?,value FROM json_each(?) WHERE true
      ON CONFLICT(day,app,metric) DO UPDATE SET total=excluded.total, processed=excluded.processed
      WHERE excluded.processed > analytics_counts.processed`,
    ).bind(app, metric, processed, JSON.stringify(Object.fromEntries(totals))),
    env.DB.prepare('INSERT OR REPLACE INTO analytics_instances VALUES (?,?,NULL)').bind(
      app,
      instance.id,
    ),
  ])
}

async function poll(env: Env, app: string, request: string, metric: Metric) {
  const catalogue = await list<{ name: string }>(
    env,
    'analyticsReportRequests/' + identifier(request) + '/reports',
  )
  const report = catalogue.find((r) => r.attributes.name === reports[metric])
  if (!report) return 'Waiting for Apple to publish reports'
  const instances = await list<Instance>(
    env,
    'analyticsReports/' + identifier(report.id) + '/instances?filter[granularity]=DAILY',
  )
  if (!instances.length) return 'Waiting for daily reports'
  const known = await env.DB.prepare(
    `SELECT instance,retry FROM analytics_instances
    WHERE app=? AND instance IN (SELECT value FROM json_each(?))`,
  )
    .bind(app, JSON.stringify(instances.map((i) => i.id)))
    .all<{ instance: string; retry: number | null }>()
  const seen = new Map(known.results.map((row) => [row.instance, row.retry]))
  const pending = instances
    .filter((i) => i.attributes.granularity === 'DAILY' && seen.get(i.id) !== null)
    .sort((a, b) => b.attributes.processingDate.localeCompare(a.attributes.processingDate))
  const next = pending.find((i) => (seen.get(i.id) ?? 0) <= Date.now())
  if (next) {
    // Defer this instance first so even a CPU timeout cannot block older reports.
    await env.DB.prepare(
      `INSERT INTO analytics_instances VALUES (?,?,?)
      ON CONFLICT(app,instance) DO UPDATE SET retry=excluded.retry WHERE retry IS NOT NULL`,
    )
      .bind(app, next.id, Date.now() + 6 * 3600_000)
      .run()
    await importInstance(env, app, metric, next)
  }
  if (pending.some((i) => i !== next && seen.has(i.id))) return 'Some reports need a retry'
  return pending.length > 1 ? 'Importing previous reports' : 'Daily reports checked'
}

/** Rotate through apps and metrics, processing at most one daily instance per call. */
export async function syncAnalytics(env: Env) {
  const apps: App[] = JSON.parse(env.APPS || '[]')
  const jobs = apps.flatMap(({ id, request }) =>
    request
      ? (Object.keys(reports) as Metric[]).map((metric) => ({ id, request, metric, checked: 0 }))
      : [],
  )
  if (!jobs.length) return
  const previous = await env.DB.prepare('SELECT app,metric,checked FROM analytics_jobs').all<{
    app: string
    metric: Metric
    checked: number
  }>()
  for (const job of jobs)
    job.checked =
      previous.results.find((row) => row.app === job.id && row.metric === job.metric)?.checked ?? 0
  const { id, request, metric } = jobs.sort((a, b) => a.checked - b.checked)[0]
  const now = Date.now()
  await env.DB.prepare("INSERT OR REPLACE INTO analytics_jobs VALUES (?,?,?,'Checking reports')")
    .bind(id, metric, now)
    .run()
  let status: string
  try {
    status = await poll(env, id, request, metric)
  } catch (error) {
    // Never log a signed URL, credentials or report contents.
    status =
      error instanceof AccessError
        ? 'Check the Sales and Reports key and request ID'
        : 'Report check failed. Retrying automatically'
  }
  await env.DB.prepare('UPDATE analytics_jobs SET status=? WHERE app=? AND metric=? AND checked=?')
    .bind(status, id, metric, now)
    .run()
}

export async function readAnalytics(db: D1Database, from: string, to: string, apps?: App[]) {
  const ids = apps?.filter((app) => app.request).map((app) => app.id)
  if (ids?.length === 0) return { rows: [], status: 'Analytics Reports are off' }
  const filter = JSON.stringify(ids ?? null)
  const [rows, jobs] = await Promise.all([
    db
      .prepare(
        `SELECT day, app,
      max(CASE WHEN metric='impressions' THEN total END) AS impressions,
      max(CASE WHEN metric='downloads' THEN total END) AS downloads
      FROM analytics_counts WHERE day BETWEEN ? AND ? AND (?='null' OR app IN (SELECT value FROM json_each(?)))
      GROUP BY day,app ORDER BY day,app`,
      )
      .bind(from, to, filter, filter)
      .all<Engagement>(),
    db
      .prepare(
        `SELECT status FROM analytics_jobs
      WHERE ?='null' OR app IN (SELECT value FROM json_each(?)) ORDER BY checked DESC`,
      )
      .bind(filter, filter)
      .all<{ status: string }>(),
  ])
  const warning = jobs.results.find((job) => job.status !== 'Daily reports checked')
  const last = rows.results.at(-1)
  return {
    rows: rows.results,
    status:
      warning?.status ??
      (last
        ? 'Latest data dated ' + last.day + ' UTC'
        : 'No analytics available for these dates yet.'),
  }
}

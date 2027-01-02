import { shift, span } from '../shared/dates'
import type { Report, Activity } from '../shared/model'
import { sample } from './demo'

async function request<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', redirect: 'error' })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw Error()
  return response.json() as Promise<T>
}
const local = import.meta.env.DEV || import.meta.env.MODE === 'demo'
/** Longer periods have no comparison, as Apple keeps daily reports for one year. */
export const comparable = (from: string, to: string) => span(from, to) <= 183
export async function feed(from: string, to: string) {
  const recent = shift(to, -183)
  const start = from > recent ? from : recent
  const events = local
    ? { demo: true }
    : await request<Activity[] | { demo: true }>('/api/events?from=' + start + '&to=' + to)
  return Array.isArray(events) ? events : sample(start, to).events
}
/** An empty start date loads everything since the first sale. */
export async function loadReport(from: string, to: string, eventEnd: string) {
  const first = from && (comparable(from, to) ? shift(from, -span(from, to)) : from)
  const synthetic = () => {
    const start = first || shift(to, -364)
    return sample(start, eventEnd, new Date(), from || start)
  }
  if (local) return synthetic()
  // Bound the work per Worker request.
  const part = (end: string, start: string, since = '') => {
    const begin = shift(end, -30)
    return request<Report>(
      '/api/report?from=' + (begin < start ? start : begin) + '&to=' + end + since,
    )
  }
  const report = await part(to, first, first ? '' : '&since')
  if (report.demo) {
    const { currencies, tax } = report
    return { ...synthetic(), currencies, tax }
  }
  const start = first || report.sales.since || shift(to, -29)
  const ends: string[] = []
  for (let end = shift(to, -31); end >= start; end = shift(end, -31)) ends.push(end)
  while (ends.length) {
    const parts = await Promise.all(ends.splice(0, 4).map((end) => part(end, start)))
    for (const { apps, sales, analytics } of parts) {
      // An import in progress can find another app between requests.
      report.apps.push(...apps.filter((a) => !report.apps.some((b) => b.id === a.id)))
      report.sales.rows.push(...sales.rows)
      report.sales.dates.push(...sales.dates)
      report.analytics.rows.push(...analytics.rows)
    }
  }
  report.sales.since = start
  report.events = await feed(from || start, eventEnd)
  return report
}

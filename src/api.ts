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
export async function feed(from: string, to: string) {
  const events = local
    ? { demo: true }
    : await request<Activity[] | { demo: true }>('/api/events?from=' + from + '&to=' + to)
  return Array.isArray(events) ? events : sample(from, to).events
}
export async function loadReport(from: string, to: string, eventEnd: string) {
  const start = shift(from, -span(from, to))
  if (local) return sample(start, eventEnd, new Date(), from)
  // Fetch recent dates first and bound the work per Worker request.
  const parts: Report[] = []
  for (let end = to; end >= start; end = shift(end, -31)) {
    const begin = shift(end, -30)
    const part = await request<Report>(
      '/api/report?from=' + (begin < start ? start : begin) + '&to=' + end,
    )
    if (part.demo) return sample(start, eventEnd, new Date(), from)
    if (parts.length && JSON.stringify(parts[0].apps) !== JSON.stringify(part.apps)) throw Error()
    parts.push(part)
  }
  const report = parts[0]
  for (const part of parts.slice(1)) {
    report.sales.rows.push(...part.sales.rows)
    report.sales.dates.push(...part.sales.dates)
    report.analytics.rows.push(...part.analytics.rows)
  }
  report.events = await feed(from, eventEnd)
  return report
}

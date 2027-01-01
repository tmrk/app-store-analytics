import type { Report, Daily, Engagement } from '../shared/model'
import { shift, span } from '../shared/dates'
export const labels = {
  downloads: 'Downloads',
  proceeds: 'Proceeds',
  purchases: 'Purchases',
  subscriptions: 'New subscriptions',
  renewals: 'Renewals',
  refunds: 'Refunds',
  redownloads: 'Redownloads',
  conversion: 'Conversion',
}
export type Metric = keyof typeof labels
export type Point = { day: string; value: number | null }
export const number = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 1 })
export function money(value: number, currency: string, precise = false) {
  return value.toLocaleString('en-GB', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    ...(precise ? {} : { maximumFractionDigits: 0, minimumFractionDigits: 0 }),
  })
}
export const format = (n: number | null, m: Metric, currency: string) =>
  n === null
    ? 'N/A'
    : m === 'proceeds'
      ? money(n, currency)
      : m === 'conversion'
        ? number(n) + '%'
        : number(n)
const calendar = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
export const shortDate = (day: string) => calendar.format(new Date(day))
export const dateRange = (from: string, to: string) =>
  calendar.formatRange(new Date(from), new Date(to)).replace(/^(\d+)\s–\s/, '$1–')
export function change(n: number | null, prev: number | null) {
  if (n === null || prev === null || prev <= 0) return null
  return Math.round((1000 * (n - prev)) / prev) / 10
}
export function summary(data: Report, from: string, to: string, app: string, currency: string) {
  const count = span(from, to)
  const first = shift(from, -count)
  const dates = new Set(data.sales.dates)
  const selected = (r: Daily | Engagement) => !app || r.app === app
  const sales = data.sales.rows.filter(selected)
  const engagement = data.analytics.rows.filter(selected)
  const countries = new Map<string, number>()
  const days = Array.from({ length: count * 2 }, (_, i) => shift(first, i))
  const totals = new Map(
    days.map((d) => [
      d,
      {
        downloads: 0,
        redownloads: 0,
        purchases: 0,
        refunds: 0,
        proceeds: 0,
        subscriptions: 0,
        renewals: 0,
        views: 0,
        installs: 0,
        pairs: 0,
      },
    ]),
  )
  for (const row of sales) {
    const t = totals.get(row.day)
    if (!t || !dates.has(row.day)) continue
    for (const k of [
      'downloads',
      'redownloads',
      'purchases',
      'refunds',
      'subscriptions',
      'renewals',
    ] as const)
      t[k] += row[k]
    if (row.currency === currency) t.proceeds += Math.round(row.proceeds * 1e6)
    if (row.day >= from && row.downloads)
      countries.set(row.country, (countries.get(row.country) || 0) + row.downloads)
  }
  for (const r of engagement) {
    const t = totals.get(r.day)
    if (t && r.impressions !== null && r.downloads !== null) {
      t.views += r.impressions
      t.installs += r.downloads
      t.pairs++
    }
  }
  const coverage = days.slice(count).filter((d) => dates.has(d)).length
  const pairs = days.slice(count).reduce((s, d) => s + totals.get(d)!.pairs, 0)
  const expected = (app ? 1 : data.apps.length) * count
  function metric(m: Metric) {
    const points = days.map((day) => {
      const t = totals.get(day)!
      const value =
        m === 'conversion'
          ? t.views
            ? (t.installs * 100) / t.views
            : null
          : !dates.has(day)
            ? null
            : m === 'proceeds'
              ? t.proceeds / 1e6
              : t[m]
      return { day, value }
    })
    const current = points.slice(count),
      previous = points.slice(0, count)
    function sum(series: Point[]) {
      if (series.every((p) => p.value === null)) return null
      if (m === 'conversion') {
        let a = 0,
          b = 0
        for (const p of series) {
          const t = totals.get(p.day)!
          a += t.installs
          b += t.views
        }
        return b ? (a * 100) / b : null
      }
      return series.reduce((s, p) => s + (p.value ?? 0), 0)
    }
    const value = sum(current),
      prior = sum(previous)
    const complete =
      m === 'conversion'
        ? pairs === expected &&
          previous.reduce((s, p) => s + totals.get(p.day)!.pairs, 0) === expected
        : coverage === count && previous.every((p) => p.value !== null)
    return { value, prior, current, previous, delta: complete ? change(value, prior) : null }
  }
  return {
    metric,
    countries: [...countries].sort((a, b) => b[1] - a[1]),
    coverage,
    count,
    pairs,
    expected,
  }
}

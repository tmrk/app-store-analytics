import type { Report, Daily, Engagement, Rates } from '../shared/model'
import { shift, span } from '../shared/dates'
export const labels = {
  proceeds: 'Proceeds',
  downloads: 'Downloads',
  purchases: 'Sales',
  subscriptions: 'New subscriptions',
  renewals: 'Renewals',
  refunds: 'Refunds',
  redownloads: 'Redownloads',
  conversion: 'Conversion',
}
export type Metric = keyof typeof labels
export type Point = { day: string; end: string; value: number | null }
/** A report row with its proceeds in the chosen currency. */
export type Line = Daily & { value: number | null }
const counts = [
  'downloads',
  'redownloads',
  'purchases',
  'refunds',
  'subscriptions',
  'renewals',
] as const
export const number = (n: number, digits = 1) =>
  n.toLocaleString('en-GB', { maximumFractionDigits: digits })
// These currencies have no subunit in everyday use.
const whole = new Set(['HUF', 'JPY', 'KRW', 'VND', 'IDR', 'CLP', 'TWD', 'COP', 'KZT', 'TZS'])
/** Read a percentage typed with a point or a comma. */
export function percentage(text: string) {
  const value = Number(text.trim().replace(',', '.'))
  return value >= 0 && value <= 100 ? value : null
}
/** Round both amounts first so that the displayed tax is their exact difference. */
export function afterTax(value: number, rate: number, currency: string) {
  const unit = whole.has(currency) ? 1 : 100
  const round = (n: number) => Math.round(n * unit) / unit
  const before = round(value),
    after = round(value * (1 - rate / 100))
  return { before, tax: round(before - after), after }
}
/** Show cents until the amount is large enough for them to stop mattering. */
export function money(value: number, currency: string, precise = false) {
  const digits = whole.has(currency) || (!precise && Math.abs(value) >= 1000) || !value ? 0 : 2
  return value
    .toLocaleString('en-GB', {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    })
    .replace('-', '−')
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
/** Name the year only when it differs from that of a nearby date. */
export const shortDate = (day: string, near = day) =>
  calendar.format(new Date(day)) +
  (day.slice(0, 4) === near.slice(0, 4) ? '' : ' ' + day.slice(0, 4))
export const dateRange = (from: string, to: string) =>
  calendar.formatRange(new Date(from), new Date(to)).replace(/^(\d+)\s–\s/, '$1–')
export const spanLabel = (p: Point) => dateRange(p.day, p.end)
/** Convert through US dollars. A currency without a rate gives null. */
export function exchange(amount: number, from: string, to: string, rates: Rates | null) {
  if (from === to) return amount
  const a = rates?.table[from],
    b = rates?.table[to]
  return a && b ? (amount / a) * b : null
}
export function change(n: number | null, prev: number | null) {
  if (n === null || prev === null || prev <= 0) return null
  return Math.round((1000 * (n - prev)) / prev) / 10
}
/** Total the rows of a period by app, product or country. */
export function breakdown(lines: Line[], by: 'app' | 'product' | 'country', metric: Metric) {
  const groups = new Map<string, Record<Exclude<Metric, 'conversion'>, number> & { row: Line }>()
  for (const row of lines) {
    const id = by === 'product' ? JSON.stringify([row.app, row.product]) : row[by]
    let item = groups.get(id)
    if (!item) {
      item = {
        row,
        proceeds: 0,
        downloads: 0,
        redownloads: 0,
        purchases: 0,
        refunds: 0,
        subscriptions: 0,
        renewals: 0,
      }
      groups.set(id, item)
    }
    for (const k of counts) item[k] += row[k]
    item.proceeds += row.value ?? 0
  }
  if (metric === 'conversion') return []
  return [...groups.values()]
    .filter((g) => (metric === 'proceeds' ? g.purchases || g.refunds : g[metric]))
    .sort((a, b) => b[metric] - a[metric])
}
export function summary(data: Report, from: string, to: string, app: string, currency: string) {
  const count = span(from, to)
  const first = shift(from, -count)
  const dates = new Set(data.sales.dates)
  const selected = (r: Daily | Engagement) => !app || r.app === app
  const sales = data.sales.rows.filter(selected)
  const engagement = data.analytics.rows.filter(selected)
  const days = Array.from({ length: count * 2 }, (_, i) => shift(first, i))
  const missing = new Set<string>()
  const lines: Line[] = []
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
    for (const k of counts) t[k] += row[k]
    const value = exchange(row.proceeds, row.currency, currency, data.rates)
    if (value === null && row.proceeds) missing.add(row.currency)
    t.proceeds += value ?? 0
    if (row.day >= from) lines.push({ ...row, value })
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
              ? Math.round(t.proceeds * 1e6) / 1e6
              : t[m]
      return { day, end: day, value }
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
    // Group long periods from the latest day so that recent figures keep whole weeks.
    const size = count > 400 ? 28 : count > 62 ? 7 : 1
    function group(series: Point[]) {
      if (size === 1) return series
      const groups: Point[] = []
      for (let end = count; end > 0; end -= size) {
        const part = series.slice(Math.max(0, end - size), end)
        groups.unshift({ day: part[0].day, end: part.at(-1)!.day, value: sum(part) })
      }
      return groups
    }
    return {
      value,
      prior,
      current: group(current),
      previous: group(previous),
      delta: complete ? change(value, prior) : null,
    }
  }
  return {
    metric,
    lines: lines.sort((a, b) => b.day.localeCompare(a.day) || (b.value ?? 0) - (a.value ?? 0)),
    missing: [...missing].sort(),
    coverage,
    count,
    pairs,
    expected,
  }
}

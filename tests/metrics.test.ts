import test from 'node:test'
import assert from 'node:assert/strict'
import { isDay, shift, span, today } from '../shared/dates'
import { sample } from '../src/demo'
import {
  afterTax,
  breakdown,
  change,
  dateRange,
  exchange,
  money,
  percentage,
  shortDate,
  summary,
} from '../src/metrics'

test('Pacific days survive daylight saving and leap years', () => {
  assert.equal(today(new Date('2026-03-08T07:59Z')), '2026-03-07')
  assert.equal(span('2026-03-08', '2026-03-09'), 2)
  assert.equal(shift('2024-02-28', 1), '2024-02-29')
  assert.equal(isDay('2025-02-29'), false)
})
test('date ranges omit repeated months and show a change of year', () => {
  assert.equal(dateRange('2026-08-01', '2026-08-30'), '1–30 Aug')
  assert.match(dateRange('2026-08-31', '2026-09-29'), /^31 Aug\s–\s29 Sept$/)
  assert.match(dateRange('2025-10-05', '2026-04-02'), /2025.*2026$/)
  assert.equal(dateRange('2026-03-08', '2026-03-08'), '8 Mar')
  assert.equal(shortDate('2026-03-08', '2026-09-01'), '8 Mar')
  assert.equal(shortDate('2025-12-31', '2026-01-01'), '31 Dec 2025')
})
test('unreported days are gaps, reported days can be zero', () => {
  const data = sample('2025-01-03', '2025-01-04')
  data.sales.rows = []
  const result = summary(data, '2025-01-04', '2025-01-05', '', 'USD').metric('downloads')
  assert.deepEqual(
    result.current.map((p) => p.value),
    [0, null],
  )
  assert.equal(result.delta, null)
  assert.equal(change(2, 0), null)
  assert.equal(change(1, 2), -50)
})
test('small amounts keep their cents and currencies convert through dollars', () => {
  const rates = { day: '2026-01-01', table: { USD: 1, EUR: 0.5, SEK: 10 } }
  assert.equal(exchange(10, 'EUR', 'SEK', rates), 200)
  assert.equal(exchange(10, 'EUR', 'EUR', null), 10)
  assert.equal(exchange(10, 'EUR', 'GBP', rates), null)
  assert.equal(money(4.2, 'USD'), '$4.20')
  assert.equal(money(4321.6, 'USD'), '$4,322')
  assert.match(money(1250.4, 'HUF', true), /1,250$/)
})
test('sales add up by product and a currency without a rate is reported', () => {
  const data = sample('2026-01-01', '2026-01-02')
  const row = {
    ...data.sales.rows[0],
    day: '2026-01-02',
    app: '0',
    product: 'Plus',
    downloads: 0,
    purchases: 1,
    refunds: 0,
    paid: 10,
    proceeds: 8,
  }
  data.rates = { day: '2026-01-01', table: { USD: 1, EUR: 0.5 } }
  data.sales.rows = [
    { ...row, currency: 'USD', charged: 'USD' },
    { ...row, currency: 'EUR', charged: 'EUR' },
    { ...row, currency: 'AED', charged: 'AED' },
    { ...row, currency: 'USD', product: 'Extra', purchases: 0, refunds: 1, proceeds: -3 },
    { ...row, currency: 'USD', day: '2026-01-01', proceeds: 100 },
  ]
  const result = summary(data, '2026-01-02', '2026-01-02', '', 'USD')
  assert.equal(result.metric('proceeds').value, 21)
  assert.deepEqual(result.missing, ['AED'])
  const totals = (by: 'app' | 'product' | 'country') =>
    breakdown(result.lines, by, 'proceeds').map((g) => [
      g.row.product,
      g.purchases,
      g.refunds,
      g.proceeds,
    ])
  assert.deepEqual(totals('product'), [
    ['Plus', 3, 0, 24],
    ['Extra', 0, 1, -3],
  ])
  assert.deepEqual(totals('app'), [['Plus', 3, 1, 21]])
  assert.equal(result.lines.length, 4)
})
test('breakdowns add up to the total for every measure', () => {
  const data = sample('2026-01-01', '2026-02-28')
  const result = summary(data, '2026-02-01', '2026-02-28', '', 'USD')
  for (const metric of ['proceeds', 'purchases', 'downloads'] as const)
    for (const by of ['app', 'product', 'country'] as const) {
      const total = breakdown(result.lines, by, metric).reduce((n, g) => n + g[metric], 0)
      assert(Math.abs(total - result.metric(metric).value!) < 1e-4, metric + ' by ' + by)
    }
})
test('the tax estimate is the difference between two rounded amounts', () => {
  assert.deepEqual(afterTax(10, 25, 'USD'), { before: 10, tax: 2.5, after: 7.5 })
  assert.deepEqual(afterTax(4.2415, 31.25, 'USD'), { before: 4.24, tax: 1.32, after: 2.92 })
  assert.deepEqual(afterTax(1459.4, 25, 'HUF'), { before: 1459, tax: 364, after: 1095 })
  assert.deepEqual(afterTax(-3, 50, 'USD'), { before: -3, tax: -1.5, after: -1.5 })
  assert.equal(percentage('31,25'), 31.25)
  assert.equal(percentage('101'), null)
  assert.equal(percentage('x'), null)
})
test('long periods group into weeks without losing a day', () => {
  const data = sample('2025-01-01', '2025-04-10')
  const { value, current } = summary(data, '2025-01-01', '2025-04-10', '', 'USD').metric(
    'downloads',
  )
  assert.equal(current.length, 15)
  assert.deepEqual([current[0].day, current[0].end], ['2025-01-01', '2025-01-02'])
  assert.deepEqual([current[14].day, current[14].end], ['2025-04-04', '2025-04-10'])
  assert.equal(
    current.reduce((n, p) => n + p.value!, 0),
    value,
  )
})
test('proceeds convert every currency, counts span currencies, conversion is weighted', () => {
  const data = sample('2025-01-01', '2025-01-04')
  data.analytics.rows = [
    { app: '0', day: '2025-01-03', downloads: 10, impressions: 50 },
    { app: '0', day: '2025-01-04', downloads: 15, impressions: 200 },
  ]
  const result = summary(data, '2025-01-03', '2025-01-04', '0', 'GBP')
  const rows = data.sales.rows.filter((r) => r.day >= '2025-01-03' && r.app === '0')
  assert.equal(result.metric('conversion').value, 10)
  assert.equal(
    result.metric('downloads').value,
    rows.reduce((s, r) => s + r.downloads, 0),
  )
  const expected = rows.reduce(
    (s, r) => s + (r.proceeds / data.rates!.table[r.currency]) * data.rates!.table.GBP,
    0,
  )
  assert(Math.abs(result.metric('proceeds').value! - expected) < 1e-4)
})

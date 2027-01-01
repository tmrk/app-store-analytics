import test from 'node:test'
import assert from 'node:assert/strict'
import { isDay, shift, span, today } from '../shared/dates'
import { sample } from '../src/demo'
import { change, summary } from '../src/metrics'

test('Pacific days survive daylight saving and leap years', () => {
  assert.equal(today(new Date('2026-03-08T07:59Z')), '2026-03-07')
  assert.equal(span('2026-03-08', '2026-03-09'), 2)
  assert.equal(shift('2024-02-28', 1), '2024-02-29')
  assert.equal(isDay('2025-02-29'), false)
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
test('proceeds respect app and currency, counts span currencies, conversion is weighted', () => {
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
  assert.equal(
    result.metric('proceeds').value,
    rows.filter((r) => r.currency === 'GBP').reduce((s, r) => s + r.proceeds, 0),
  )
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseFor } from './database'
import { parseRates, readRates, syncRates } from '../worker/rates'

const quotes = (rate = 0.9) => [
  { date: '2026-03-10', base: 'USD', quote: 'EUR', rate },
  { date: '2026-03-09', base: 'USD', quote: 'SEK', rate: 10 },
]
test('rates are checked four times a day and survive a failed request', async (t) => {
  let now = Date.parse('2026-03-10T02:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { sqlite, DB } = databaseFor('0004_rates')
  t.after(() => sqlite.close())
  let response = Response.json(quotes())
  const requests = t.mock.method(globalThis, 'fetch', async () => response)
  assert.equal(await readRates(DB), null)
  await syncRates({ DB })
  await syncRates({ DB })
  assert.equal(requests.mock.callCount(), 1)
  const expected = { day: '2026-03-10', table: { USD: 1, EUR: 0.9, SEK: 10 } }
  assert.deepEqual(await readRates(DB), expected)
  for (const failure of [new Response(null, { status: 500 }), Response.json({ rates: {} })]) {
    now += 6 * 3600_000
    response = failure
    await syncRates({ DB })
    assert.deepEqual(await readRates(DB), expected)
  }
  assert.equal(requests.mock.callCount(), 3)
})
test('malformed rates are rejected as a whole', () => {
  assert.throws(() => parseRates([...quotes(), { ...quotes()[1], rate: -1 }]))
  assert.throws(() => parseRates([quotes()[1]]))
  assert.throws(() => parseRates(quotes(Number.NaN)))
})

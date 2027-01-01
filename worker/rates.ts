import type { Rates } from '../shared/model'

const source = 'https://api.frankfurter.dev/v2/rates?base=USD'
const interval = 6 * 3600_000

/** Keep one table of daily reference rates. The request contains no account or sales data. */
export async function syncRates({ DB }: { DB: D1Database }) {
  const now = Date.now()
  // Reserve the check first so that a failure waits for the next interval.
  const claimed = await DB.prepare(
    `INSERT INTO rates(id, checked) VALUES (1, ?1)
    ON CONFLICT(id) DO UPDATE SET checked = ?1 WHERE checked <= ?1 - ?2 RETURNING id`,
  )
    .bind(now, interval)
    .first()
  if (!claimed) return
  try {
    const response = await fetch(source, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    })
    if (response.status !== 200) {
      await response.body?.cancel()
      return
    }
    const rates = parseRates(await response.json())
    await DB.prepare('UPDATE rates SET day = ?, quotes = ? WHERE id = 1')
      .bind(rates.day, JSON.stringify(rates.table))
      .run()
  } catch {
    // Keep the previous table. Its date stays visible in the dashboard.
  }
}

export function parseRates(body: unknown): Rates {
  if (!Array.isArray(body)) throw new Error('Unexpected rates')
  const table: Rates['table'] = { USD: 1 }
  let day = ''
  for (const { base, quote, rate, date } of body) {
    if (base !== 'USD' || !/^[A-Z]{3}$/.test(quote)) continue
    if (typeof rate !== 'number' || !(rate > 0) || !/^\d{4}-\d\d-\d\d$/.test(date))
      throw new Error('Unexpected rates')
    table[quote] = rate
    // Sources publish at different times. Date the table by the euro rate.
    if (quote === 'EUR') day = date
  }
  if (!day) throw new Error('Unexpected rates')
  return { day, table }
}

export async function readRates(db: D1Database): Promise<Rates | null> {
  const row = await db
    .prepare('SELECT day, quotes FROM rates WHERE id = 1 AND quotes IS NOT NULL')
    .first<{ day: string; quotes: string }>()
  return row && { day: row.day, table: JSON.parse(row.quotes) }
}

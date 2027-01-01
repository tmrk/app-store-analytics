import type { Activity, Report } from '../shared/model'
import { shift, span, today } from '../shared/dates'

const apps = ['Summit', 'Daylight', 'Folio', 'Tide', 'Orbit'].map((name, i) => ({
  id: String(i),
  name,
}))
const territories = ['US', 'GB', 'DE', 'CA', 'AU', 'SE', 'JP', 'FR']
const share = [0.37, 0.17, 0.12, 0.1, 0.09, 0.06, 0.05, 0.04]
const kinds = [
  'purchase',
  'renewal',
  'subscription',
  'purchase',
  'refund',
  'cancellation',
  'expiry',
] as const
const sequence = [0, 1, 2, 3, 4, 0, 1, 3, 0, 2, 1]
export function sample(from: string, to: string, now = new Date(), eventsFrom = from): Report {
  const result: Report = {
    apps,
    demo: true,
    sales: { rows: [], dates: [], status: 'Synthetic sales reports' },
    analytics: { rows: [], status: 'Synthetic engagement reports' },
    events: [],
  }
  const current = today(now)
  for (let day = from; day <= to && day < current; day = shift(day, 1)) {
    result.sales.dates.push(day)
    const age = span(day, current) - 1
    let seed = Date.parse(day) / 86400000
    function random() {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const wave =
      1 + 0.15 * Math.sin(age * 0.9 + 2) + 0.09 * Math.cos(age * 0.37) + (random() - 0.5) * 0.24
    apps.forEach(({ id }, i) => {
      const base = [355, 215, 146, 91, 47][i]
      const trend = 1 + [0.38, 0.22, -0.13, 0.37, -0.04][i] * Math.exp(-age / 29)
      const units = base * wave * trend * (0.85 + random() * 0.3)
      let total = 0
      territories.forEach((country, j) => {
        const downloads = Math.round(units * share[j] * (0.78 + 0.44 * random()))
        total += downloads
        const purchases = Math.round(
          downloads * [0.12, 0.15, 0.09, 0.085, 0.12][i] * (0.6 + random() * 0.8),
        )
        const refunds = Math.floor(purchases * 0.04 + random())
        const subscriptions = Math.floor(purchases * 0.32)
        const renewals = Math.floor(purchases * 0.43)
        const currency = j === 5 ? 'SEK' : j === 1 ? 'GBP' : j === 2 || j === 7 ? 'EUR' : 'USD'
        const price = [4.99, 3.99, 7.99, 2.99, 5.99][i] * (currency === 'SEK' ? 10 : 1)
        result.sales.rows.push({
          app: id,
          day,
          country,
          currency,
          downloads,
          redownloads: Math.round(downloads * 0.18),
          purchases,
          subscriptions,
          renewals,
          refunds,
          proceeds: Math.round((purchases - refunds) * price * 85) / 100,
        })
      })
      if (age >= 3)
        result.analytics.rows.push({
          app: id,
          day,
          impressions: Math.round(total * (9 + random() * 5)),
          downloads: total,
        })
    })
  }
  const end = to >= current ? now.getTime() : Date.parse(to + 'T23:59:00Z')
  for (let i = 0; i < 500; i++) {
    const at = new Date(end - 60000 * (3 + i * 8 + Math.floor(i * i * 0.09)))
    if (today(at) < eventsFrom) break
    const app = String(sequence[i % sequence.length])
    const kind = kinds[i % kinds.length]
    const priced = ['purchase', 'subscription', 'renewal'].includes(kind)
    const event: Activity = {
      at: at.toISOString(),
      app,
      kind,
      country: territories[i % 8],
      detail: kind === 'purchase' ? 'Lifetime' : 'Plus monthly',
      signedTime: kind === 'cancellation',
    }
    if (priced) {
      event.amount = (
        kind === 'purchase'
          ? [24.99, 19.99, 24.99, 34.99, 39.99, 299, 3500, 24.99]
          : [4.99, 3.99, 4.99, 6.99, 7.99, 59, 700, 4.99]
      )[i % 8]
      event.currency = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'SEK', 'JPY', 'EUR'][i % 8]
    }
    result.events.push(event)
  }
  return result
}

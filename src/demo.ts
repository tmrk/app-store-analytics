import type { Report } from '../shared/model'
import { shift, span, today } from '../shared/dates'

const apps = ['Summit', 'Daylight', 'Folio', 'Tide', 'Orbit'].map((name, i) => ({
  id: String(i),
  name,
}))
const territories = ['US', 'GB', 'DE', 'CA', 'AU', 'SE', 'JP', 'FR', 'HU', 'NL', 'NO', 'BR']
const share = [0.34, 0.15, 0.11, 0.09, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.02, 0.01]
const products = [
  ['Summit Plus', 'Map pack'],
  ['Daylight Pro', 'Monthly plan'],
  ['Folio Lifetime', 'Reading themes'],
  ['Tide Pro', 'Tip jar'],
  ['Orbit Lifetime', 'Sky atlas'],
]
// Illustrative exchange rates for synthetic sales.
const table: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.78,
  SEK: 10.4,
  HUF: 355,
  CAD: 1.37,
  AUD: 1.52,
  JPY: 150,
  NOK: 10.6,
  BRL: 5.4,
}
const charges = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'SEK', 'JPY', 'EUR', 'HUF', 'EUR', 'NOK', 'BRL']
export function sample(from: string, to: string, now = new Date(), eventsFrom = from): Report {
  const result: Report = {
    apps,
    demo: true,
    sales: { rows: [], dates: [], status: 'Synthetic sales reports', since: eventsFrom },
    analytics: { rows: [], status: 'Synthetic engagement reports' },
    events: [],
    currencies: ['USD', 'EUR', 'GBP', 'SEK'],
    tax: 30,
    rates: { day: shift(today(now), -1), table },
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
      const base = [38, 24, 15, 9, 5][i]
      const trend = 1 + [0.38, 0.22, -0.13, 0.37, -0.04][i] * Math.exp(-age / 29)
      const units = base * wave * trend * (0.85 + random() * 0.3)
      let total = 0
      territories.forEach((country, j) => {
        const downloads = Math.floor(units * share[j] + random())
        total += downloads
        const charged = charges[j]
        const row = (product: string) => ({
          app: id,
          day,
          product,
          country,
          currency: charged,
          charged,
          paid: 0,
          proceeds: 0,
          downloads: 0,
          redownloads: 0,
          purchases: 0,
          subscriptions: 0,
          renewals: 0,
          refunds: 0,
        })
        if (downloads)
          result.sales.rows.push({
            ...row(''),
            downloads,
            redownloads: Math.floor(downloads * 0.18 + random()),
          })
        products[i].forEach((product, k) => {
          const rate = [0.035, 0.03, 0.028, 0.03, 0.05][i] * (k ? 0.5 : 1)
          const purchases = Math.floor(units * share[j] * rate + random())
          const refunds = random() > 0.9985 ? 1 : 0
          if (!purchases && !refunds) return
          const dollars = [
            [4.99, 1.99],
            [7.99, 2.99],
            [19.99, 1.99],
            [3.99, 0.99],
            [9.99, 2.99],
          ][i][k]
          const local = dollars * table[charged]
          const price =
            charged === 'JPY' || charged === 'HUF'
              ? Math.round(local / 10) * 10
              : Math.max(1, Math.round(local)) - 0.01
          const plan = i === 1 && k === 1
          const renewals = plan ? Math.round(purchases * 0.6) : 0
          result.sales.rows.push({
            ...row(product),
            purchases,
            refunds,
            renewals,
            subscriptions: plan ? purchases - renewals : 0,
            paid: Math.round((purchases - refunds) * price * 100) / 100,
            proceeds: Math.round((purchases - refunds) * price * 85) / 100,
          })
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
  // Derive the feed from the same sales so that both views agree.
  const sold = result.sales.rows.filter((r) => r.day >= eventsFrom && (r.purchases || r.refunds))
  for (const [i, r] of sold.entries()) {
    const at =
      Date.parse(r.day + 'T09:00:00Z') + ((i * 7919) % 1260) * 60000 + ((i * 37) % 60) * 1000
    const event = { app: r.app, country: r.country, detail: r.product }
    for (let n = 0; n < r.purchases; n++)
      result.events.push({
        ...event,
        at: new Date(at + n * 300000).toISOString(),
        kind: n < r.subscriptions ? 'subscription' : r.renewals ? 'renewal' : 'purchase',
        amount: Math.round((100 * r.paid) / (r.purchases - r.refunds || 1)) / 100,
        currency: r.charged,
      })
    if (r.refunds) result.events.push({ ...event, at: new Date(at).toISOString(), kind: 'refund' })
    if (r.subscriptions && i % 3 === 0)
      result.events.push({
        ...event,
        at: new Date(at + 3600000).toISOString(),
        kind: 'cancellation',
        signedTime: true,
      })
  }
  if (to >= current)
    for (const [i, minutes] of [18, 96, 205].entries())
      result.events.push({
        app: String(i),
        at: new Date(now.getTime() - minutes * 60000).toISOString(),
        kind: 'purchase',
        country: territories[i],
        detail: products[i][0],
        amount: [4.99, 5.99, 17.99][i],
        currency: charges[i],
      })
  result.events = result.events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500)
  return result
}

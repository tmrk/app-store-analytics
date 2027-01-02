import type { App, Daily } from '../shared/model'

const downloads = new Set(['1', '1E', '1EP', '1EU', '1F', '1T', 'F1'])
const redownloads = new Set(['3', '3F', '3T', 'F3'])
const excluded = new Set(['7', '7F', '7T', 'F7', 'IA3', '1-B', 'F1-B'])

function decimal(value: string) {
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) throw new Error('Invalid sales figure')
  return Number(value)
}

/**
 * A daily report has no transaction times. Keep Apple's Pacific date intact.
 * Without a list of apps, include every app and identify each by its SKU. A purchase names its
 * parent by SKU, and that app can be absent from the same report.
 */
export function parseSales(text: string, day: string, apps?: Pick<App, 'id' | 'sku'>[]) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const fields = lines[0]
    .toLowerCase()
    .split('\t')
    .map((field) => field.trim())
  function column(name: string) {
    const index = fields.indexOf(name)
    if (index < 0 || fields.lastIndexOf(name) !== index) throw new Error('Unexpected sales columns')
    return index
  }

  const productType = column('product type identifier')
  const appleId = column('apple identifier')
  const sku = column('sku')
  const title = column('title')
  const parent = column('parent identifier')
  const begin = column('begin date')
  const end = column('end date')
  const territory = column('country code')
  const proceedsCurrency = column('currency of proceeds')
  const customerCurrency = column('customer currency')
  const quantity = column('units')
  const price = column('customer price')
  const proceeds = column('developer proceeds')
  const subscription = column('subscription')
  const bundle = column('cmb')
  const bySku = new Map(apps?.map((app) => [app.sku, app.id]))
  const ids = new Set(apps?.map((app) => app.id))
  const found = new Map<string, { sku: string; id: string; name: string }>()
  const rows = new Map<string, Daily>()
  const expected = day.replace(/^(\d+)-(\d+)-(\d+)$/, '$2/$3/$1')
  let partial = false

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue
    // Apple can fill an empty column with a space.
    const values = lines[i].split('\t').map((value) => value.trim())
    if (values[begin] !== expected || values[end] !== expected || values.length < fields.length) {
      throw new Error('Incomplete or unexpected daily report')
    }
    const type = values[productType]
    if (!apps && !values[parent] && values[sku] && !type.endsWith('-B'))
      found.set(values[sku], {
        sku: values[sku],
        id: values[appleId],
        name: values[title].slice(0, 120) || values[sku],
      })
    if (excluded.has(type)) continue
    const app = !apps
      ? values[parent] || values[sku]
      : values[parent]
        ? bySku.get(values[parent])
        : values[appleId]
    if (!app || (apps && !ids.has(app))) continue
    if (apps && !values[parent] && bySku.get(values[sku]) !== app)
      throw new Error('Check the app SKU')

    const units = decimal(values[quantity])
    // Apple can sign the price as well as the units on a refund.
    const each = Math.abs(decimal(values[price]))
    const paid = units > 0 && each > 0
    const perUnit = decimal(values[proceeds])
    const country = values[territory]
    const currency = values[proceedsCurrency]
    const charged = values[customerCurrency]
    const product = values[parent] ? values[title].slice(0, 120) || values[sku] : ''
    if (
      !Number.isSafeInteger(units) ||
      !/^[A-Z]{2}$/.test(country) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !/^[A-Z]{3}$/.test(charged)
    ) {
      throw new Error('Invalid sales row')
    }
    if (!units) {
      // A zero-unit adjustment gives no reliable refund count or per-unit total.
      partial = true
      continue
    }
    const key = JSON.stringify([app, product, country, currency, charged])
    let row = rows.get(key)
    if (!row) {
      row = {
        day,
        app,
        product,
        country,
        currency,
        paid: 0,
        charged,
        downloads: 0,
        redownloads: 0,
        purchases: 0,
        refunds: 0,
        subscriptions: 0,
        renewals: 0,
        proceeds: 0,
      }
      rows.set(key, row)
    }
    // Accumulate in hundredths, matching the precision of the report.
    row.proceeds += Math.round(perUnit * 100) * units
    row.paid += Math.round(each * 100) * units
    if (!Number.isSafeInteger(row.proceeds) || !Number.isSafeInteger(row.paid))
      throw new Error('Proceeds exceed the supported range')
    if (units < 0) {
      if (values[bundle] !== 'CMB-C') row.refunds -= units
      continue
    }
    if (downloads.has(type)) row.downloads += units
    if (redownloads.has(type)) row.redownloads += units
    if (paid) row.purchases += units
    const kind = values[subscription].toLowerCase()
    if (kind === 'new') row.subscriptions += units
    if (kind === 'renew' || kind === 'renewal') row.renewals += units
  }
  for (const row of rows.values()) {
    row.proceeds /= 100
    row.paid /= 100
  }
  return { rows: [...rows.values()], partial, found: [...found.values()] }
}

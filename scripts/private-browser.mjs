import { preview } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

// Exercise the private bundle without a Cloudflare session or credentials.
const server = await preview({ build: { outDir: 'dist' }, preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
})
try {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    timezoneId: 'UTC',
    hasTouch: true,
  })
  page.setDefaultTimeout(5000)
  let authorised = true
  let empty = false
  let reports = 0
  const app = { id: '1', name: 'Test portfolio' }
  const idle = { id: '2', name: 'Quiet app' }
  const errors = []
  const countries = ['GB', 'US', 'DE', 'FR', 'SE', 'NO', 'DK', 'FI', 'IE', 'NL', 'ES', 'IT']
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.install({ time: new Date('2026-10-12T12:00Z') })
  await page.route('**/api/*', async (route) => {
    if (!authorised) return route.fulfill({ status: 403 })
    const url = new URL(route.request().url())
    if (url.pathname === '/api/events') return route.fulfill({ json: [] })
    const to = url.searchParams.get('to')
    const from = url.searchParams.get('from')
    assert((Date.parse(to) - Date.parse(from)) / 86400000 <= 30)
    reports++
    const current = !empty && from <= '2026-10-10' && to >= '2026-10-10'
    return route.fulfill({
      json: {
        apps: [app, idle],
        sales: {
          dates: current ? ['2026-10-10'] : [],
          rows: current
            ? countries.map((country, i) => ({
                app: app.id,
                day: '2026-10-10',
                product: i ? 'Plus' : '',
                country,
                currency: i ? 'EUR' : 'SEK',
                charged: i ? 'EUR' : 'SEK',
                paid: 2,
                downloads: i ? 1 : 1223,
                purchases: 1,
                proceeds: i ? 1 : 10,
                subscriptions: 2,
                refunds: 0,
                redownloads: 10,
                renewals: 2,
              }))
            : [],
          status: 'One report',
          requested: empty ? 0 : 12,
        },
        analytics: { rows: [], status: 'Off' },
        currencies: ['USD', 'SEK'],
        tax: 25,
        rates: { day: '2026-10-09', table: { USD: 1, EUR: 0.5, SEK: 10 } },
      },
    })
  })
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' })
  await page.getByRole('status', { name: 'Loading reports' }).waitFor()
  await page.getByText('12 sales · 1,234 downloads · 1 of 30 days reported').waitFor()
  assert(reports >= 1)
  await page.getByText('Still importing, 12 of 365 days so far').waitFor()
  // 11 euro sales and one in kronor convert to a single total.
  const total = () => page.locator('.figure').innerText()
  // The dialog leaves the page shortly after the key press.
  const dismiss = async () => {
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'detached' })
  }
  assert.equal(await total(), '$23.00')
  assert.match(await page.locator('.net').innerText(), /^\$17\.25\s*after tax$/)
  await page.locator('.net').click()
  await page.getByLabel('Tax rate').fill('32,5')
  assert.match(await page.locator('dialog dl').innerText(), /−\$7\.47[^]*\$15\.53/)
  await page.getByLabel('Tax rate').fill('200')
  await dismiss()
  assert.match(await page.locator('.net').innerText(), /^\$15\.53/)
  await page.getByRole('button', { name: 'USD', exact: true }).click()
  await page.getByRole('button', { name: 'SEK', exact: true }).click()
  assert.match(await total(), /230\.00$/)
  assert.match(await page.locator('.parts .row').last().innerText(), /Quiet app[^]*0 sales/)
  assert.equal(await page.locator('.sales .row').count(), 5)
  await page.locator('.sales').getByRole('button', { name: 'All 12' }).click()
  assert.equal(await page.locator('.sales .row').count(), 12)
  await page.locator('.sales .row').last().click()
  assert.match(await page.locator('dialog').innerText(), /Customer paid[^]*Proceeds[^]*After tax/)
  await dismiss()
  await page.getByRole('button', { name: 'Countries' }).click()
  assert.equal(await page.locator('.parts .row').count(), 5)
  await page.locator('.parts').getByRole('button', { name: 'All 12' }).click()
  assert.equal(await page.locator('.parts .row').count(), 12)
  assert.equal(await page.getByRole('button', { name: 'Activity' }).count(), 0)
  await page.getByRole('button', { name: 'Preferences' }).click()
  await page.getByRole('button', { name: /Tax rate/ }).click()
  await page.getByLabel('Tax rate').fill('0')
  await dismiss()
  assert.equal(await page.getByText('after tax').count(), 0)
  assert.equal(await page.getByText('Demo', { exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('1234')), false)
  assert.equal(await page.evaluate(async () => (await caches.keys()).length), 0)
  empty = true
  await page.reload()
  await page.getByText('No reports yet').waitFor()
  empty = false
  await page.reload()
  await page.locator('.figure').waitFor()
  authorised = false
  await page.clock.fastForward(31000)
  await page.getByRole('alert').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /1,234|Test portfolio/)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}

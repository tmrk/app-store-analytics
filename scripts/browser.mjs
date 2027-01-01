import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({
  build: { outDir: 'dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
})
try {
  for (const width of [390, 320, 768, 1024, 1366]) {
    const context = await browser.newContext({
      viewport: { width, height: width > 900 ? 960 : 844 },
      timezoneId: 'UTC',
      colorScheme: width === 390 ? 'dark' : 'light',
      hasTouch: width < 640,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.clock.setFixedTime(new Date('2026-09-30T16:45:00Z'))
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('.apps').waitFor({ timeout: 10000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(300)
    const check = async () =>
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    if (width === 320 || width === 768)
      await page.screenshot({ path: 'test-results/store-' + width + '.png' })
    if ([1366, 390].includes(width)) {
      await page.screenshot({ path: 'test-results/store-' + width + '.png' })
      const issues = await new AxeBuilder({ page }).analyze()
      assert.deepEqual(
        issues.violations.map((v) => [v.id, v.nodes[0].target, v.nodes.length]),
        [],
      )
      const button = (name) => page.getByRole('button', { name })
      await button(/est. proceeds/i)
        .first()
        .click()
      assert.equal(await page.locator('.chartTitle span').innerText(), 'Proceeds / day')
      await page.getByRole('slider').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.getByRole('slider').getAttribute('aria-valuenow'), '2')
      assert.equal(await page.locator('.spark i').count(), 5)
      await page.getByTitle('Compare previous period').click()
      assert.equal(await page.locator('.metrics .delta').count(), 0)
      await button(/Summit/)
        .first()
        .click()
      assert.equal(await page.locator('h1').innerText(), 'Summit')
      await button('Last 30 days').click()
      await button('Last 7 days').click()
      await page.locator('.performance').waitFor()
      await button('Last 7 days').click()
      await page.locator('input').first().fill('2025-03-08')
      await page.locator('input').last().fill('2025-03-08')
      await button('Apply dates').click()
      await page.locator('.performance').waitFor()
      await check()
      await button('Preferences').click()
      await page.getByLabel('Proceeds currency').selectOption('EUR')
      await page.getByLabel('Activity time zone').selectOption('UTC')
      await page.keyboard.press('Escape')
      assert.match(await page.locator('.tools').innerText(), /EUR/)
      await button('Activity').first().click()
      await page.screenshot({ path: 'test-results/activity-' + width + '.png' })
      await page.getByLabel('Filter activity').selectOption('refund')
      await page.locator('.event').first().waitFor({ timeout: 4000 })
      assert.match(await page.locator('.event').first().innerText(), /Refund/)
      await check()
      await page.reload()
      await page.locator('.apps').waitFor()
      assert.match(await page.locator('.tools').innerText(), /EUR/)
    }
    await check()
    assert.deepEqual(errors, [])
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}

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
  const inspect = async (width) => {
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
    await page.locator('.parts .row').first().waitFor({ timeout: 10000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(300)
    const check = async () =>
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert(await page.getByText('Demo', { exact: true }).isVisible())
    const chart = await page.evaluate(() => ({
      drawn: Number(document.querySelector('.plot line').getAttribute('x2')),
      width: document.querySelector('.plot').clientWidth,
    }))
    assert.equal(chart.drawn, chart.width)
    if (width === 320 || width === 768)
      await page.screenshot({ path: 'test-results/store-' + width + '.png' })
    if ([1366, 390].includes(width)) {
      await page.screenshot({ path: 'test-results/store-' + width + '.png' })
      const issues = await new AxeBuilder({ page }).analyze()
      assert.deepEqual(
        issues.violations.map((v) => [v.id, v.nodes[0].target, v.nodes.length]),
        [],
      )
      const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
      const leader = page.locator('.parts .value').first()
      const figure = page.locator('.figure')
      const total = await leader.innerText()
      assert.match(await page.locator('.net').innerText(), /\$[\d,.]+\s*after tax/)
      await page.getByRole('slider').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.getByRole('slider').getAttribute('aria-valuenow'), '2')
      assert.notEqual(await leader.innerText(), total)
      await page.keyboard.press('Escape')
      assert.equal(await leader.innerText(), total)
      if (width === 390) {
        const area = await page.getByRole('slider').boundingBox()
        await page.touchscreen.tap(area.x + area.width * 0.6, area.y + area.height / 2)
        assert(Number(await page.getByRole('slider').getAttribute('aria-valuenow')) > 12)
        assert.equal(
          await page.getByRole('slider').evaluate((el) => getComputedStyle(el).outlineStyle),
          'none',
        )
        await page.waitForTimeout(200)
        await page.screenshot({ path: 'test-results/detail-390.png' })
        assert.notEqual(await leader.innerText(), total)
        await page.locator('.heading .end').click()
        assert.equal(await leader.innerText(), total)
      }
      for (const view of ['Products', 'Countries']) {
        await button(view).click()
        assert.match(await page.locator('.parts .row').first().innerText(), /sale[^]*after tax/)
        await check()
      }
      await button('Proceeds').click()
      await button(/^Downloads/).click()
      assert.match(await figure.innerText(), /^[\d,]+$/)
      assert.equal(await page.locator('.net').count(), 0)
      assert.equal(await button('Products').count(), 0)
      await button('Downloads').click()
      await button(/^Conversion/).click()
      assert.match(await figure.innerText(), /%$/)
      await button('Conversion').click()
      await button(/^Proceeds/).click()
      await button('Apps').click()
      await page.locator('.parts .row', { hasText: 'Summit' }).click()
      assert.equal(await page.locator('h1').innerText(), 'Summit')
      assert.equal(await button('Apps').count(), 0)
      await page.locator('.sales .row').first().click()
      const sale = await page.locator('dialog').innerText()
      assert.match(sale, /Customer paid[^]*Commission and sales tax[^]*Proceeds[^]*Your tax, 30%/)
      const dialog = await new AxeBuilder({ page }).analyze()
      assert.deepEqual(
        dialog.violations.map((v) => [v.id, v.nodes[0].target]),
        [],
      )
      await page.waitForTimeout(200)
      await page.screenshot({ path: 'test-results/sale-' + width + '.png' })
      await page.keyboard.press('Escape')
      await button('7D').click()
      await figure.waitFor()
      await page.screenshot({ path: 'test-results/week-' + width + '.png' })
      await button('Choose dates').click()
      await page.locator('input').first().fill('2025-03-08')
      await page.locator('input').last().fill('2025-03-08')
      await button('Apply dates').click()
      await figure.waitFor()
      await check()
      await page.screenshot({ path: 'test-results/app-' + width + '.png' })
      await button('90D').click()
      await figure.waitFor()
      await button('Preferences').click()
      await page.getByLabel('Compare').selectOption('on')
      await page.getByLabel('Activity time zone').selectOption('UTC')
      await page.keyboard.press('Escape')
      assert.match(await page.locator('.caption').innerText(), /: \$[\d,.]+$/)
      await button('USD').click()
      await button('EUR').click()
      assert.match(await figure.innerText(), /^€/)
      await button('Activity').click()
      await page.locator('.feed .row').first().waitFor()
      await page.screenshot({ path: 'test-results/activity-' + width + '.png' })
      const audit = await new AxeBuilder({ page }).analyze()
      assert.deepEqual(
        audit.violations.map((v) => [v.id, v.nodes[0].target]),
        [],
      )
      await page.getByLabel('Filter activity').selectOption('refund')
      await page.locator('.feed .row').first().waitFor({ timeout: 4000 })
      assert.match(await page.locator('.feed .row').first().innerText(), /Refund/)
      await check()
      await button('Overview').click()
      await page.reload()
      await figure.waitFor()
      assert.match(await figure.innerText(), /^€/)
    }
    await check()
    assert.deepEqual(errors, [])
    await context.close()
  }
  // Two groups keep the run short without starving the animation timers.
  const groups = [
    [390, 320, 768],
    [1366, 1024],
  ]
  await Promise.all(
    groups.map(async (widths) => {
      for (const width of widths) await inspect(width)
    }),
  )
} finally {
  await browser.close()
  await server.close()
}

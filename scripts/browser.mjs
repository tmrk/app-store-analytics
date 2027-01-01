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
    await page.locator('.apps').waitFor({ timeout: 10000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(300)
    const check = async () =>
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert(await page.getByText('Demo', { exact: true }).isVisible())
    const chart = await page.evaluate(() => ({
      drawn: Number(document.querySelector('.plot line').getAttribute('x2')) + 38,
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
      const button = (name) => page.getByRole('button', { name })
      await button(/est. proceeds/i)
        .first()
        .click()
      assert.equal(
        await page.locator('.metrics [aria-pressed=true] .name').innerText(),
        'Est. proceeds',
      )
      const total = await page.locator('.track .value').first().innerText()
      await page.getByRole('slider').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.getByRole('slider').getAttribute('aria-valuenow'), '2')
      assert.notEqual(await page.locator('.track .value').first().innerText(), total)
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('.track .value').first().innerText(), total)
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
        assert.notEqual(await page.locator('.track .value').first().innerText(), total)
        await page.keyboard.press('Escape')
      }
      await page.getByTitle('Compare previous period').click()
      assert.equal(await page.locator('.metrics .delta').count(), 0)
      assert.equal(await page.getByTitle('Compare previous period').innerText(), 'Compare')
      await button(/Summit/)
        .first()
        .click()
      assert.equal(await page.locator('h1').innerText(), 'Summit')
      await button('Last 30 days').click()
      await button('All time').click()
      await page.locator('.performance').waitFor()
      assert.equal(await page.locator('.versus').count(), 0)
      assert(await page.getByRole('region', { name: 'Products' }).isVisible())
      assert.match(await page.locator('.sales .event').first().innerText(), /\$\d+\.\d\d[^]*paid/)
      await check()
      await button('All time').click()
      await button('Last 7 days').click()
      await page.locator('.performance').waitFor()
      await page.screenshot({ path: 'test-results/week-' + width + '.png' })
      await button('Last 7 days').click()
      await page.locator('input').first().fill('2025-03-08')
      await page.locator('input').last().fill('2025-03-08')
      await button('Apply dates').click()
      await page.locator('.performance').waitFor()
      await check()
      await page.screenshot({ path: 'test-results/app-' + width + '.png' })
      await button('Preferences').click()
      const lines = page.locator('dialog .option > svg:first-child')
      const edges = await lines.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))
      assert.deepEqual(edges, [edges[0], edges[0]])
      await page.getByLabel('Proceeds currency').selectOption('EUR')
      await page.getByLabel('Activity time zone').selectOption('UTC')
      await page.keyboard.press('Escape')
      assert.match(await page.locator('.tools').innerText(), /EUR/)
      await button('8 Mar').click()
      await button('Last 90 days').click()
      await button('Activity').first().click()
      await page.screenshot({ path: 'test-results/activity-' + width + '.png' })
      const audit = await new AxeBuilder({ page }).analyze()
      assert.deepEqual(
        audit.violations.map((v) => [v.id, v.nodes[0].target]),
        [],
      )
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

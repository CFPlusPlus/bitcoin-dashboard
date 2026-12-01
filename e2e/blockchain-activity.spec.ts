import { block } from '../src/test/bitcoin-fixtures'
import { test, expect } from './fixtures'
import { activityHistoryFixture } from '../src/test/activity-fixtures'
const dir = 'docs/screenshots/phase-2.14/'
const now = Date.parse('2026-11-20T12:00:00Z')
test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
for (const theme of ['dark', 'light']) {
  test('activity layout, precision and keyboard inspection · ' + theme, async ({ page }) => {
    const paths: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/api/bitcoin/activity')) paths.push(r.url())
    })
    await page.clock.install({ time: now })
    await page.clock.setFixedTime(now)
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
    // Use one dated chain snapshot for the network detail and its surrounding reference page.
    const tip = 900143
    const stamp = new Date(now).toISOString()
    const sample = (data: unknown) => ({ source: 'mempool.space', updatedAt: stamp, data })
    await page.route('**/api/bitcoin/height', (r) => r.fulfill({ json: sample({ height: tip }) }))
    await page.route('**/api/bitcoin/blocks', (r) =>
      r.fulfill({
        json: sample(
          Array.from({ length: 6 }, (_, i) => ({
            ...block,
            height: tip - i,
            hash: (tip - i).toString(16).padStart(64, '0'),
            timestamp: now / 1000 - 900 - i * 720,
            transactionCount: 1440,
            sizeBytes: 1470000 + i * 1935,
            weightUnits: 3850000 + i * 12007,
          })),
        ),
      }),
    )
    const volumes = [920000, 2000000, 4000000, 2000000, 1000000, 500000, 150000]
    await page.route('**/api/bitcoin/mempool', (r) =>
      r.fulfill({
        json: sample({
          transactionCount: 8426,
          virtualSizeBytes: volumes.reduce((a, b) => a + b),
          totalFeeSats: 48320000,
          feeHistogram: volumes.map((virtualSizeBytes, i) => ({
            feeRate: [0.5, 1, 2, 4, 8, 16, 32][i],
            virtualSizeBytes,
          })),
        }),
      }),
    )
    await page.goto('/blockchain')
    const history = page.getByRole('region', { name: 'Transaktionsaktivität' })
    const metrics = page.getByRole('region', { name: 'Bestätigte Netzwerkaktivität' })
    await expect(history.locator('canvas')).toBeVisible()
    await expect(metrics).toContainText('172.800')
    await expect(metrics).toContainText('12 Min. 0 Sek.')
    await expect(metrics).toContainText('2 TX/s')
    await page.evaluate(() => document.fonts.ready)
    await page
      .locator('.page-source,.activity-status p')
      .evaluateAll((nodes) => nodes.forEach((n) => n.prepend('Testfixture 2.14 · ')))
    for (const width of [1440, 390, 768, 1024, 1920, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
      for (const size of [100, 200]) {
        await page.evaluate((s) => {
          document.documentElement.style.fontSize = s + '%'
        }, size)
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                if (document.documentElement.scrollWidth <= window.innerWidth) return []
                return [
                  String(document.documentElement.scrollWidth),
                  ...[...document.querySelectorAll('body *')]
                    .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
                    .slice(0, 20)
                    .map((el) => el.tagName + '.' + el.className),
                ]
              }),
            { message: 'Reflow at ' + width + 'px / ' + size + '%' },
          )
          .toEqual([])
        if (([1440, 390].includes(width) && size === 100) || (width === 320 && size === 200)) {
          await page.screenshot({
            path: dir + 'blockchain-' + width + '-' + size + '-' + theme + '-fixture.png',
            fullPage: true,
          })
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%'
    })
    await history.getByRole('button', { name: '90 Tage' }).press('Enter')
    await expect(history.getByRole('button', { name: '90 Tage' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(history.getByText('Im dargestellten Verlauf fehlen Blockgruppen.')).toBeVisible()
    await history.locator('summary').press('Enter')
    await expect(history.getByRole('table')).toBeVisible()
    await history.locator('summary').press('Enter')
    await metrics.locator('summary').press('Enter')
    await expect(metrics).toContainText('205.920')
    if (theme === 'dark') {
      await metrics.screenshot({ path: dir + 'network-detail-fixture.png' })
      await history.screenshot({ path: dir + 'history-90d-fixture.png' })
      const canvas = history.locator('canvas').first()
      await canvas.scrollIntoViewIfNeeded()
      // Hit an actual rendered bar: ECharts adjusts the time-axis padding on resize.
      const position = await canvas.evaluate((e) => {
        const el = e as HTMLCanvasElement
        const rect = el.getBoundingClientRect()
        const ctx = el.getContext('2d')!
        const y = Math.floor(el.height * 0.68)
        const row = ctx.getImageData(0, y, el.width, 1).data
        const color = getComputedStyle(el).getPropertyValue('--data-secondary').trim().slice(1)
        const expected = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16))
        for (let x = el.width - 1; x > 0; x--) {
          if (expected.every((c, i) => row[x * 4 + i] === c))
            return { x: ((x - 2) * rect.width) / el.width, y: (y * rect.height) / el.height }
        }
        throw Error('No transaction bar rendered')
      })
      const before = await canvas.evaluate((e) => (e as HTMLCanvasElement).toDataURL())
      await canvas.hover({ position })
      await expect
        .poll(() => canvas.evaluate((e) => (e as HTMLCanvasElement).toDataURL()))
        .not.toBe(before)
      await history.screenshot({ path: dir + 'history-tooltip-fixture.png' })
    }
    expect(paths).toHaveLength(2)
  })
}
test('history retains validated values through refresh failure, offline and reconnect', async ({
  page,
  context,
}) => {
  let good = true
  await page.route('**/api/bitcoin/activity-history', (r) =>
    r.fulfill({ json: good ? activityHistoryFixture(now) : {} }),
  )
  await page.clock.install({ time: now })
  await page.clock.setFixedTime(now)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/blockchain')
  const h = page.getByRole('region', { name: 'Transaktionsaktivität' })
  await expect(h.locator('canvas')).toBeVisible()
  good = false
  await h.getByRole('button', { name: 'Aktualisieren', exact: true }).click()
  await expect(h.getByRole('status')).toContainText('Veraltet')
  await expect(h.locator('canvas')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Bestätigte Netzwerkaktivität' })).toContainText(
    '172.800',
  )
  await h.getByRole('status').evaluate((e) => e.prepend('Testfixture 2.14 · '))
  await h.screenshot({ path: dir + 'history-stale-fixture.png' })
  await context.setOffline(true)
  await expect(h.getByRole('status')).toContainText('Offline')
  good = true
  await context.setOffline(false)
  await expect(h.getByRole('button', { name: 'Aktualisieren', exact: true })).toBeEnabled()
  await expect(h.getByRole('status')).not.toContainText('Veraltet')
})

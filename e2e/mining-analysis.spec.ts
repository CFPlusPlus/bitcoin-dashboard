import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { historyFixture, poolFixture } from '../src/test/mining-analysis-fixtures'
const now = Date.parse('2026-11-20T12:00:00Z')
const evidence = 'docs/screenshots/phase-2.13/'
test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
async function open(page: Page, width = 1440, theme = 'dark') {
  await page.clock.install({ time: now })
  await page.clock.setFixedTime(now)
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
  await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
  await page.goto('/mining')
  await page.locator('.page-source').evaluate((el) => {
    el.textContent = 'Testfixture 2.13 · synthetische Prüfdaten'
  })
  await page.evaluate(() => document.fonts.ready)
}
async function mark(page: Page) {
  // Keep the fixture caption visible on both full-page and cropped evidence.
  await page.locator('.mining-study-footer p').evaluateAll((elements) =>
    elements.forEach((el) => {
      if (!el.textContent?.startsWith('Synthetische Prüfdaten'))
        el.prepend('Synthetische Prüfdaten · ')
    }),
  )
}
for (const theme of ['dark', 'light']) {
  test('analysis visuals, accessible data and layout · ' + theme, async ({ page }) => {
    await open(page, 1440, theme)
    const history = page.getByRole('region', { name: 'Hashrate & Difficulty' })
    const pools = page.getByRole('region', { name: 'Mining-Pools' })
    await expect(history.locator('canvas')).toBeVisible()
    await expect(pools.getByText('Unbekannte Zuordnung')).toBeVisible()
    await mark(page)
    for (const width of [1440, 390, 768, 1024, 1920, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
      for (const size of ['100%', '200%']) {
        await page.evaluate((s) => {
          document.documentElement.style.fontSize = s
        }, size)
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(width)
        if (([1440, 390].includes(width) && size === '100%') || (width === 320 && size === '200%'))
          await page.screenshot({
            path:
              evidence +
              'mining-' +
              width +
              '-' +
              size.replace('%', '') +
              '-' +
              theme +
              '-fixture.png',
            fullPage: true,
          })
      }
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%'
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await history.getByRole('button', { name: 'Gesamtverlauf' }).click()
    await expect(history.getByRole('img', { name: /Gesamtverlauf/ })).toBeVisible()
    await expect(pools.getByRole('button', { name: '1 Woche' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(history.locator('canvas')).toBeVisible()
    if (theme === 'dark') {
      await mark(page)
      await history.screenshot({ path: evidence + 'history-all-fixture.png' })
      const canvas = history.locator('canvas').first()
      const before = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
      await canvas.hover({ position: { x: 400, y: 100 } })
      await expect
        .poll(() => canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL()))
        .not.toBe(before)
      await history.screenshot({ path: evidence + 'history-tooltip-fixture.png' })
      await pools.screenshot({ path: evidence + 'pools-week-fixture.png' })
    }
    expect(await history.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  })
}
test('analysis keyboard periods, zoom and position, pool grouping and navigation cache', async ({
  page,
}) => {
  const paths: string[] = []
  page.on('request', (r) => {
    if (/\/api\/mining\/(history|pools)/.test(r.url())) paths.push(r.url())
  })
  await open(page)
  const history = page.getByRole('region', { name: 'Hashrate & Difficulty' })
  const pools = page.getByRole('region', { name: 'Mining-Pools' })
  await expect(history.locator('canvas')).toBeVisible()
  await pools.getByRole('button', { name: '24 Stunden' }).press('Enter')
  await expect(pools.locator('.mining-total')).toContainText('144')
  const range = history.getByRole('button', { name: '1 Monat' })
  await range.focus()
  await expect(range).toBeFocused()
  await range.press('Enter')
  const img = history.getByRole('img')
  await expect(img).toHaveAccessibleName(/1 Monat/)
  const full = await img.getAttribute('aria-label')
  await history.getByRole('button', { name: 'Vergrößern' }).press('Enter')
  await expect(img).not.toHaveAccessibleName(full!)
  const before = await img.getAttribute('aria-label')
  await history.getByRole('slider', { name: 'Position' }).press('Home')
  await expect(img).not.toHaveAccessibleName(before!)
  await history.locator('canvas').hover({ position: { x: 125, y: 95 } })
  await history.getByRole('button', { name: 'Zoom zurücksetzen' }).press('Enter')
  await expect(img).toHaveAccessibleName(full!)
  await pools.getByRole('button', { name: 'Alle Pools anzeigen' }).press('Enter')
  await expect(pools.getByText('Solo', { exact: true })).toBeVisible()
  await pools.getByRole('button', { name: 'Kompakte Rangliste' }).press('Enter')
  await expect(pools.getByText('Weitere Pools (3)')).toBeVisible()
  await page.getByRole('link', { name: 'Blockchain', exact: true }).click()
  await page.getByRole('link', { name: 'Netzwerk & Mining' }).click()
  await expect(history.getByRole('img')).toHaveAccessibleName(/1 Jahr/)
  await expect(pools.getByRole('button', { name: '1 Woche' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(paths).toHaveLength(4)
})
test('independent pending period, invalid refresh, stale cache, offline and recovery', async ({
  page,
  context,
}) => {
  let mode: 'loading' | 'invalid' | 'success' = 'loading'
  let release: () => void = () => {}
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/mining/history?period=1m', async (route) => {
    if (mode === 'loading') await waiting
    await route.fulfill({ json: mode === 'invalid' ? {} : historyFixture('1m', now) })
  })
  await open(page, 390, 'light')
  const history = page.getByRole('region', { name: 'Hashrate & Difficulty' })
  const pools = page.getByRole('region', { name: 'Mining-Pools' })
  await expect(history.locator('canvas')).toBeVisible()
  await history.getByRole('button', { name: '1 Monat' }).click()
  await expect(history.getByRole('status')).toContainText('geladen')
  await expect(history.getByRole('img')).toHaveCount(0)
  await mark(page)
  await history.screenshot({ path: evidence + 'history-loading-fixture.png' })
  mode = 'invalid'
  release()
  await expect(history.getByRole('status')).toContainText('Ungültige Daten')
  await history.screenshot({ path: evidence + 'history-error-fixture.png' })
  await expect(pools.getByText('Unbekannte Zuordnung')).toBeVisible()
  mode = 'success'
  await history.getByRole('button', { name: 'Abruf wiederholen' }).press('Enter')
  await expect(history.getByRole('img')).toBeVisible()
  mode = 'invalid'
  await history.getByRole('button', { name: 'Aktualisieren' }).click()
  await expect(history.getByRole('status')).toContainText('Veraltet')
  await expect(history.getByRole('img')).toBeVisible()
  await context.setOffline(true)
  await expect(pools.getByRole('status')).toContainText('Offline')
  await pools.getByRole('button', { name: '3 Tage' }).click()
  await expect(pools.locator('.mining-ranking')).toHaveCount(0)
  mode = 'success'
  await context.setOffline(false)
  await expect(pools.locator('.mining-total')).toContainText(
    String(poolFixture('3d', now).data.blockCount),
  )
  await expect(history.getByRole('status')).toContainText('Daten verfügbar')
})

import { activityFixture, activityHistoryFixture } from '../src/test/activity-fixtures'
import { test as base, expect } from '@playwright/test'
import type { BitcoinResources } from '../shared/bitcoin'
import { block, difficulty } from '../src/test/bitcoin-fixtures'
import { marketSnapshot } from '../src/test/market-fixtures'
import { marketHistory } from '../src/test/market-history-fixtures'
import { historyDays, marketCurrency } from '../shared/market-validation'
import { isHistoryPeriod, isPoolPeriod } from '../shared/mining'
import { historyFixture, poolFixture } from '../src/test/mining-analysis-fixtures'
import { dominance, fearGreed } from '../src/test/market-indicator-fixtures'
import { hashrateFixture, krakenAck, krakenTicker } from '../src/test/kraken-fixtures'

const resources: BitcoinResources = {
  'difficulty-adjustment': difficulty,
  height: { height: 900000 },
  'latest-block': block,
  blocks: [block],
  fees: { fastest: 2, halfHour: 1.5, hour: 1, economy: 0.5, minimum: 0.1 },
  mempool: {
    transactionCount: 123,
    virtualSizeBytes: 456789,
    totalFeeSats: 9876,
    feeHistogram: [{ feeRate: 0.1, virtualSizeBytes: 1234 }],
  },
}

// Every UI test is isolated, mocks same-origin data and rejects unexpected traffic/errors.
export const test = base.extend<{ browserDiagnostics: void; apiStatus: number }>({
  apiStatus: [200, { option: true }],
  browserDiagnostics: [
    async ({ page, apiStatus }, use) => {
      const errors: string[] = []
      // Intercepts every socket. Nothing connects to a real provider, even on unrelated routes.
      await page.routeWebSocket('**/*', (ws) => {
        if (ws.url() !== 'wss://ws.kraken.com/v2') {
          errors.push(`Unexpected websocket: ${ws.url()}`)
          ws.close()
          return
        }
        ws.onMessage(async (message) => {
          const request = JSON.parse(String(message))
          if (
            request.method !== 'subscribe' ||
            request.params?.channel !== 'ticker' ||
            request.params?.event_trigger !== 'trades'
          ) {
            errors.push('Unexpected Kraken subscription')
            return
          }
          const now = await page.evaluate(() => Date.now())
          for (const pair of ['BTC/EUR', 'BTC/USD'] as const) {
            ws.send(JSON.stringify(krakenAck(pair, now)))
            ws.send(
              JSON.stringify(
                krakenTicker(pair, pair === 'BTC/EUR' ? 72000 : 80000, 'snapshot', now),
              ),
            )
          }
        })
      })
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        const expectedHttpError =
          apiStatus !== 200 &&
          new RegExp(
            `Failed to load resource: the server responded with a status of ${apiStatus}\\b`,
          ).test(message.text()) &&
          (message.location().url.startsWith('http://127.0.0.1:8799/api/bitcoin/') ||
            message.location().url.startsWith('http://127.0.0.1:8799/api/market/'))
        if (message.type() === 'error' && !expectedHttpError) errors.push(message.text())
      })
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url())
        if (url.origin !== 'http://127.0.0.1:8799') {
          errors.push(`Unexpected external request: ${url.origin}${url.pathname}`)
          await route.abort()
        } else if (url.pathname.startsWith('/api/')) {
          if (['/api/bitcoin/activity', '/api/bitcoin/activity-history'].includes(url.pathname)) {
            const now = await page.evaluate(() => Date.now())
            await route.fulfill({
              json: url.pathname.endsWith('history')
                ? activityHistoryFixture(now)
                : activityFixture(now),
            })
            return
          }
          const period = url.searchParams.get('period')
          if (url.pathname === '/api/mining/history' && isHistoryPeriod(period)) {
            await route.fulfill({
              json: historyFixture(period, await page.evaluate(() => Date.now())),
            })
            return
          }
          if (url.pathname === '/api/mining/pools' && isPoolPeriod(period)) {
            await route.fulfill({
              json: poolFixture(period, await page.evaluate(() => Date.now())),
            })
            return
          }
          if (url.pathname === '/api/mining/hashrate') {
            await route.fulfill({ json: hashrateFixture(await page.evaluate(() => Date.now())) })
            return
          }
          if (
            url.pathname === '/api/market/dominance' ||
            url.pathname === '/api/market/fear-greed'
          ) {
            const now = await page.evaluate(() => Date.now())
            await route.fulfill({
              json: url.pathname.endsWith('dominance') ? dominance(now) : fearGreed(now),
            })
            return
          }
          if (url.pathname === '/api/market/snapshot') {
            await route.fulfill({ json: marketSnapshot(await page.evaluate(() => Date.now())) })
            return
          }
          if (url.pathname === '/api/market/history') {
            await route.fulfill({
              json: marketHistory(
                await page.evaluate(() => Date.now()),
                historyDays(Number(url.searchParams.get('days'))),
                marketCurrency(url.searchParams.get('currency')),
              ),
            })
            return
          }
          const resource = url.pathname.replace('/api/bitcoin/', '')
          if (!Object.hasOwn(resources, resource)) {
            errors.push(`Unmocked API request: ${url.pathname}`)
            await route.abort()
            return
          }
          await route.fulfill({
            status: apiStatus,
            json:
              apiStatus === 200
                ? {
                    data: resources[resource as keyof BitcoinResources],
                    source: 'mempool.space',
                    updatedAt: new Date(await page.evaluate(() => Date.now())).toISOString(),
                  }
                : { error: 'CONTROLLED_TEST_ERROR' },
          })
        } else await route.continue()
      })
      await use()
      expect(errors, 'Unexpected browser errors or external requests').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

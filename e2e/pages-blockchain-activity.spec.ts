import { test, expect } from '@playwright/test'
import {
  Miniflare,
  convertV4MiniflareOptions,
  Log,
  LogLevel,
  Response as RuntimeResponse,
} from 'miniflare'
import { resolve } from 'node:path'
import { activityHistoryData, metricsData, parseActivity } from '../shared/blockchain-activity'
test('compiled blockchain routes gate each resource and isolate outbound headers', async () => {
  for (const metrics of [true, false]) {
    const calls: string[] = []
    const runtime = new Miniflare(
      convertV4MiniflareOptions({
        workers: [
          {
            name: 'pages',
            modules: true,
            scriptPath: resolve('.wrangler/build/index.js'),
            compatibilityDate: '2026-10-26',
            bindings: {
              BLOCKCHAIN_ACTIVITY_ENABLED: String(metrics),
              BLOCKCHAIN_ACTIVITY_HISTORY_ENABLED: String(!metrics),
            },
            outboundService: async (req) => {
              const url = new URL(req.url)
              expect(url.origin).toBe('https://mempool.space')
              expect(url.pathname).toBe(
                metrics ? '/api/v1/goggles/24h/1' : '/api/v1/goggles/2y/1008',
              )
              for (const key of ['Cookie', 'Authorization', 'Cf-Access-Jwt-Assertion'])
                expect(req.headers.has(key)).toBe(false)
              calls.push(url.pathname)
              return RuntimeResponse.json(
                Array.from({ length: metrics ? 144 : 1 }, (_, i) => ({
                  bucketSize: metrics ? '1' : '1008',
                  startHeight: metrics ? 900000 + i : 900 * 1008,
                  avgTimestamp: Math.floor(Date.now() / 1000) - 144 * 720 + i * 720,
                  txCount: '1440',
                })),
              )
            },
          },
        ],
        log: new Log(LogLevel.NONE),
      }),
    )
    try {
      for (const resource of ['activity', 'activity-history']) {
        const enabled = (resource === 'activity') === metrics
        const response = await runtime.dispatchFetch(
          'https://dashboard.test/api/bitcoin/' + resource,
          {
            headers: {
              Cookie: 'private',
              Authorization: 'private',
              'Cf-Access-Jwt-Assertion': 'private',
            },
          },
        )
        expect(response.status).toBe(enabled ? 200 : 503)
        expect(response.headers.get('Cache-Control')).toBe('no-store')
        const raw = await response.json()
        if (!enabled) expect(raw).toEqual({ error: { code: 'ACTIVITY_NOT_RELEASED' } })
        else if (metrics) expect(parseActivity(raw, metricsData).data.transactionsPerSecond).toBe(2)
        else expect(parseActivity(raw, activityHistoryData).data.points).toHaveLength(1)
      }
      expect(calls).toHaveLength(1)
    } finally {
      await runtime.dispose()
    }
  }
})

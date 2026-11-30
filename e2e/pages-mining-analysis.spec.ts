import { test, expect } from '@playwright/test'
import {
  Miniflare,
  convertV4MiniflareOptions,
  Log,
  LogLevel,
  Response as RuntimeResponse,
} from 'miniflare'
import { resolve } from 'node:path'
import { historyFixture, poolFixture } from '../src/test/mining-analysis-fixtures'
import { historyData, parseMining, poolData } from '../shared/mining'

test('compiled mining routes share the monthly provider request and gate each resource', async () => {
  for (const enabled of [false, true]) {
    const paths: string[] = []
    const runtime = new Miniflare(
      convertV4MiniflareOptions({
        workers: [
          {
            name: 'pages',
            modules: true,
            scriptPath: resolve('.wrangler/build/index.js'),
            compatibilityDate: '2026-10-26',
            bindings: {
              MINING_HASHRATE_ENABLED: 'true',
              MINING_HISTORY_ENABLED: String(enabled),
              MINING_POOLS_ENABLED: String(enabled),
            },
            outboundService: async (request) => {
              const url = new URL(request.url)
              expect(url.origin).toBe('https://mempool.space')
              expect(request.method).toBe('GET')
              for (const header of ['Cookie', 'Authorization', 'Cf-Access-Jwt-Assertion'])
                expect(request.headers.has(header)).toBe(false)
              paths.push(url.pathname)
              if (url.pathname === '/api/v1/mining/hashrate/1m')
                return RuntimeResponse.json({
                  ...historyFixture('1m', Date.now()).data,
                  currentHashrate: 1e21,
                })
              expect(url.pathname).toBe('/api/v1/mining/pools/1w')
              return RuntimeResponse.json(poolFixture('1w', Date.now()).data)
            },
          },
        ],
        log: new Log(LogLevel.NONE),
      }),
    )
    try {
      const call = (path: string) =>
        runtime.dispatchFetch('https://dashboard.test/api/mining/' + path, {
          headers: {
            Cookie: 'private',
            Authorization: 'private',
            'Cf-Access-Jwt-Assertion': 'private',
          },
        })
      expect((await call('hashrate')).status).toBe(200)
      for (const path of ['history?period=1m', 'pools?period=1w']) {
        const res = await call(path)
        expect(res.status).toBe(enabled ? 200 : 503)
        expect(res.headers.get('cache-control')).toBe('no-store')
        const raw = await res.json()
        if (enabled) {
          if (path.startsWith('history'))
            expect(parseMining(raw, '1m', historyData).data.hashrates.length).toBeGreaterThan(0)
          else expect(parseMining(raw, '1w', poolData).data.blockCount).toBe(1008)
          expect(await (await call(path)).json()).toEqual(raw)
        } else expect(raw).toEqual({ error: { code: 'MINING_NOT_RELEASED' } })
      }
      expect(paths).toEqual(
        enabled
          ? ['/api/v1/mining/hashrate/1m', '/api/v1/mining/pools/1w']
          : ['/api/v1/mining/hashrate/1m'],
      )
    } finally {
      await runtime.dispose()
    }
  }
})

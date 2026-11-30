// @vitest-environment node
import { afterEach, it, expect, vi } from 'vitest'
import { createAnalysisHandler } from '../../functions/lib/mining-analysis'
import { createMonthSource } from '../../functions/lib/hashrate'
import { createHashrateHandler } from '../../functions/api/mining/hashrate'
import { miningLimit, miningTtl } from '../../shared/mining'
import { historyFixture, poolFixture } from './mining-analysis-fixtures'

function context(
  query = '?period=1m',
  method = 'GET',
  enabled = 'true',
): Parameters<ReturnType<typeof createAnalysisHandler>>[0] {
  return {
    request: new Request('https://dashboard.test/api/mining/history' + query, {
      method,
      headers: {
        Cookie: 'private',
        Authorization: 'private',
        'Cf-Access-Jwt-Assertion': 'private',
      },
    }),
    params: {},
    functionPath: '/api/mining/history',
    env: {
      MINING_HISTORY_ENABLED: enabled,
      MINING_POOLS_ENABLED: enabled,
      ASSETS: { fetch: vi.fn<typeof fetch>() },
    },
    data: {},
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
    next: vi.fn(async () => new Response()),
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
for (const resource of ['history', 'pools'] as const) {
  function install(response: () => Response | Promise<Response>) {
    const fetcher = vi.fn(response)
    vi.stubGlobal('fetch', fetcher)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    return fetcher
  }
  const data = () =>
    resource === 'pools'
      ? poolFixture('1m', Date.now()).data
      : historyFixture('1m', Date.now()).data
  it.each([
    '',
    '?period=',
    '?period=1m&period=1m',
    '?period=1m&url=https://example.org',
    '?period=2d',
    '?url=1m',
  ])('rejects ' + resource + ' parameter %s without fetch', async (search) => {
    const fetcher = install(() => Response.json({}))
    expect((await createAnalysisHandler(resource)(context(search))).status).toBe(400)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it(
    resource + ' enforces method and gate before cache, strips credentials and provider extras',
    async () => {
      const load = createAnalysisHandler(resource)
      const fetcher = install(() => Response.json({ ...data(), private: 'forbidden' }))
      const method = await load(context('?period=1m', 'POST'))
      expect(method.status).toBe(405)
      expect(method.headers.get('Allow')).toBe('GET')
      const res = await load(context())
      expect(res.status).toBe(200)
      expect(await res.text()).not.toContain('forbidden')
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        'https://mempool.space/api/v1/mining/' +
          (resource === 'history' ? 'hashrate' : 'pools') +
          '/1m',
        expect.objectContaining({ headers: { Accept: 'application/json' }, redirect: 'manual' }),
      )
      const disabled = await load(context('?period=1m', 'GET', 'false'))
      expect(disabled.status).toBe(503)
      expect(disabled.headers.get('Cache-Control')).toBe('no-store')
      expect(disabled.headers.get('X-Frame-Options')).toBe('DENY')
      expect(disabled.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(await disabled.json()).toEqual({ error: { code: 'MINING_NOT_RELEASED' } })
      expect(fetcher).toHaveBeenCalledOnce()
    },
  )
  it(
    resource + ' deduplicates, separates periods, expires and recovers after failure',
    async () => {
      vi.useFakeTimers()
      let valid = true
      const fetcher = install(() => Response.json(valid ? data() : {}))
      const load = createAnalysisHandler(resource)
      const [a, b] = await Promise.all([load(context()), load(context())])
      expect(await a.json()).toEqual(await b.json())
      expect(fetcher).toHaveBeenCalledOnce()
      expect((await load(context('?period=3m'))).status).toBe(200)
      expect((await load(context())).status).toBe(200)
      expect(fetcher).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(miningTtl(resource, '1m'))
      valid = false
      expect((await load(context())).status).toBe(502)
      valid = true
      expect((await load(context())).status).toBe(200)
      expect(fetcher).toHaveBeenCalledTimes(4)
    },
  )
  it.each([
    ['limit', 429, 'UPSTREAM_RATE_LIMIT'],
    ['timeout', 504, 'UPSTREAM_TIMEOUT'],
    ['invalid', 502, 'UPSTREAM_INVALID_RESPONSE'],
    ['oversize', 502, 'UPSTREAM_INVALID_RESPONSE'],
    ['provider', 502, 'UPSTREAM_UNAVAILABLE'],
    ['network', 502, 'UPSTREAM_UNAVAILABLE'],
  ] as const)(resource + ' isolates %s and returns a safe envelope', async (mode, status, code) => {
    const fetcher = install(() => {
      if (mode === 'timeout') throw new DOMException('private', 'TimeoutError')
      if (mode === 'network') throw new Error('private')
      if (mode === 'limit' || mode === 'provider')
        return new Response('private', { status: mode === 'limit' ? 429 : 500 })
      return new Response(
        mode === 'oversize' ? ' '.repeat(miningLimit[resource] + 1) : 'invalid JSON',
        { headers: { 'content-type': 'application/json' } },
      )
    })
    const load = createAnalysisHandler(resource)
    const res = await load(context('?period=3m'))
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: { code } })
    if (mode === 'limit') {
      expect(res.headers.get('Retry-After')).toBe('600')
      expect((await load(context())).status).toBe(429)
      expect(fetcher).toHaveBeenCalledOnce()
    }
  })
}
it.each(['both', 'current', 'history'] as const)(
  'shares one simultaneous 1m transport with independent %s projections',
  async (mode) => {
    const month = createMonthSource()
    const current = createHashrateHandler(month)
    const history = createAnalysisHandler('history', month)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetcher = vi.fn(() =>
      Promise.resolve(
        Response.json({
          ...(mode !== 'current' ? historyFixture('1m', Date.now()).data : {}),
          ...(mode !== 'history' ? { currentHashrate: 1e21 } : {}),
        }),
      ),
    )
    vi.stubGlobal('fetch', fetcher)
    const ctx = context('')
    const [a, b] = await Promise.all([
      current({ ...ctx, env: { ...ctx.env, MINING_HASHRATE_ENABLED: 'true' } }),
      history(context()),
    ])
    expect(a.status).toBe(mode === 'history' ? 502 : 200)
    expect(b.status).toBe(mode === 'current' ? 502 : 200)
    expect(fetcher).toHaveBeenCalledOnce()
  },
)

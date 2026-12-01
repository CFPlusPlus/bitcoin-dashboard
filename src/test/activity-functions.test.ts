// @vitest-environment node
import { it, expect, vi, afterEach } from 'vitest'
import {
  activityHandler,
  normalizeMetrics,
  normalizeActivityHistory,
} from '../../functions/lib/blockchain-activity'
import { parseActivity, metricsData, activityHistoryData } from '../../shared/blockchain-activity'
import { activityFixture } from './activity-fixtures'

const now = Date.parse('2026-11-20T12:00:00Z')
const fixture = activityFixture(now)
const blocks = () =>
  Array.from({ length: 144 }, (_, i) => ({
    bucketSize: '1',
    startHeight: 900000 + i,
    avgTimestamp: fixture.data.startTime + i * 720,
    txCount: i === 0 ? '999' : '1440',
  }))
const group = {
  bucketSize: '1008',
  startHeight: 900 * 1008,
  txCount: '1008000',
  avgTimestamp: fixture.data.startTime,
}
function context(
  search = '',
  method = 'GET',
  enabled = 'true',
): Parameters<ReturnType<typeof activityHandler>>[0] {
  return {
    request: new Request('https://dashboard.test/api/bitcoin/activity' + search, {
      method,
      headers: {
        Cookie: 'private',
        Authorization: 'private',
        'Cf-Access-Jwt-Assertion': 'private',
      },
    }),
    params: {},
    functionPath: '/api/bitcoin/activity',
    env: {
      BLOCKCHAIN_ACTIVITY_ENABLED: enabled,
      BLOCKCHAIN_ACTIVITY_HISTORY_ENABLED: enabled,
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
it('uses height order, excludes the start block and both 24h and rate boundaries agree with hand calculations', () => {
  const rows = blocks().reverse()
  expect(normalizeMetrics(rows, now).data).toEqual(fixture.data)
  expect(parseActivity(fixture, metricsData).data).toEqual(fixture.data)
})
it('keeps equal and reversed local miner times and refuses to extrapolate a short sample', () => {
  const rows = blocks()
  rows[50].avgTimestamp = rows[49].avgTimestamp
  rows[70].avgTimestamp = rows[69].avgTimestamp - 15
  expect(normalizeMetrics(rows, now).data).toEqual(fixture.data)
  for (const [i, r] of rows.entries()) r.avgTimestamp = fixture.data.startTime + i * 500
  expect(normalizeMetrics(rows, now).data.rolling.transactions).toBeNull()
})
it.each([
  'short',
  'duplicate',
  'gap',
  'equal endpoints',
  'negative duration',
  'fraction',
  'unsafe',
  'empty block',
  'future',
  'wrong resolution',
])('rejects invalid activity: %s', (scenario) => {
  const rows = blocks()
  if (scenario === 'short') rows.pop()
  if (scenario === 'duplicate') rows[40] = rows[41]
  if (scenario === 'gap') rows[0].startHeight--
  if (scenario === 'equal endpoints') rows[143].avgTimestamp = rows[0].avgTimestamp
  if (scenario === 'negative duration') rows[143].avgTimestamp = rows[0].avgTimestamp - 1
  if (scenario === 'fraction') rows[4].txCount = '2.5'
  if (scenario === 'unsafe') rows[4].txCount = '9007199254740992'
  if (scenario === 'empty block') rows[4].txCount = '0'
  if (scenario === 'future') rows[4].avgTimestamp = now / 1000 + 7201
  if (scenario === 'wrong resolution') rows[4].bucketSize = '1008'
  expect(() => normalizeMetrics(rows, now)).toThrow()
})
it('preserves empty series and missing groups and rejects duplicate or out-of-order normalized groups', () => {
  expect(normalizeActivityHistory([], now).points).toEqual([])
  const later = {
    ...group,
    startHeight: group.startHeight + 2016,
    avgTimestamp: group.avgTimestamp + 100,
  }
  const data = normalizeActivityHistory([later, group], now)
  expect(data.points.map((p) => p.startHeight)).toEqual([group.startHeight, later.startHeight])
  expect(() => activityHistoryData({ ...data, points: data.points.reverse() }, now)).toThrow()
  expect(() => normalizeActivityHistory([group, group], now)).toThrow()
  expect(() => normalizeActivityHistory(Array(97).fill(group), now)).toThrow()
  expect(() => metricsData({ ...fixture.data, transactionsPerSecond: 3 }, now)).toThrow()
  expect(() =>
    metricsData(
      { ...fixture.data, rolling: { ...fixture.data.rolling, startMtp: fixture.data.startTime } },
      now,
    ),
  ).toThrow()
})
for (const resource of ['activity', 'history'] as const) {
  it(
    'gates ' + resource + ' before cache and validates, coalesces, expires and sanitizes requests',
    async () => {
      vi.useFakeTimers()
      vi.setSystemTime(now)
      const handler = activityHandler(resource),
        fetcher = vi
          .fn()
          .mockImplementation(() => Response.json(resource === 'activity' ? blocks() : [group]))
      vi.stubGlobal('fetch', fetcher)
      expect((await handler(context('?period=2d'))).status).toBe(400)
      expect((await handler(context('', 'POST'))).headers.get('Allow')).toBe('GET')
      expect((await handler(context('', 'GET', 'false'))).status).toBe(503)
      expect(fetcher).not.toHaveBeenCalled()
      const [a, b] = await Promise.all([handler(context()), handler(context())])
      expect(a.status).toBe(200)
      expect(await a.json()).toEqual(await b.json())
      expect((await handler(context())).status).toBe(200)
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        'https://mempool.space/api/v1/goggles/' + (resource === 'activity' ? '24h/1' : '2y/1008'),
        expect.objectContaining({ headers: { Accept: 'application/json' }, redirect: 'manual' }),
      )
      expect((await handler(context('', 'GET', 'false'))).status).toBe(503)
      vi.setSystemTime(now + 3600001)
      await handler(context())
      expect(fetcher).toHaveBeenCalledTimes(2)
    },
  )
}
it.each(['bad', 'oversize', '429', '503', 'network', 'timeout'])(
  'returns bounded, safe errors for %s',
  async (mode) => {
    const handler = activityHandler('history')
    const fetcher = vi.fn(() => {
      if (mode === 'timeout') throw new DOMException('private', 'TimeoutError')
      if (mode === 'network') throw Error('private')
      return ['429', '503'].includes(mode)
        ? new Response('private', { status: Number(mode) })
        : Response.json(mode === 'bad' ? {} : 'x'.repeat(32768))
    })
    vi.stubGlobal('fetch', fetcher)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await handler(context())
    expect(r.status).toBe(mode === '429' ? 429 : mode === 'timeout' ? 504 : 502)
    expect(await r.text()).not.toContain('private')
    if (mode === '429') {
      expect(r.headers.get('Retry-After')).toBe('600')
      expect((await handler(context())).status).toBe(429)
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
  },
)
it.each([600, 450])(
  'extends the median-time boundary with a fixed maximum at %i seconds per block',
  async (step) => {
    const recent = blocks().map((r, i) => ({
      ...r,
      avgTimestamp: fixture.data.startTime + i * step,
      txCount: '10',
    }))
    const fetcher = vi.fn((url: string) => {
      if (url.includes('goggles')) return Response.json(recent)
      const anchor = Number(url.split('/').pop())
      return Response.json(
        Array.from({ length: 10 }, (_, i) => {
          const height = anchor - i
          return {
            height,
            id: height.toString(16).padStart(64, '0'),
            previousblockhash: (height - 1).toString(16).padStart(64, '0'),
            timestamp: fixture.data.startTime + (height - 900000) * step,
            tx_count: 10,
          }
        }),
      )
    })
    vi.stubGlobal('fetch', fetcher)
    const response = await activityHandler('activity')(context())
    expect(response.status).toBe(200)
    const raw = await response.json()
    const { data } = parseActivity(raw, metricsData)
    expect(data.rolling.transactions).toBe(step === 600 ? 1440 : null)
    expect(data.transactions).toBe(1430)
    expect(fetcher).toHaveBeenCalledTimes(step === 600 ? 3 : 4)
  },
)
it('rejects a divergent historical overlap', async () => {
  const recent = blocks().map((r, i) => ({ ...r, avgTimestamp: fixture.data.startTime + i * 500 }))
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(Response.json(recent))
    .mockReturnValueOnce(
      Response.json(
        Array.from({ length: 10 }, (_, i) => ({
          height: 900001 - i,
          id: (900001 - i).toString(16).padStart(64, '0'),
          previousblockhash: (900000 - i).toString(16).padStart(64, '0'),
          tx_count: 1,
          timestamp: fixture.data.startTime,
        })),
      ),
    )
  vi.stubGlobal('fetch', fetcher)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const r = await activityHandler('activity')(context())
  expect(r.status).toBe(502)
  expect(await r.json()).toEqual({ error: { code: 'UPSTREAM_INVALID_RESPONSE' } })
})

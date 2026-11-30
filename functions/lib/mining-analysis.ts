import { HASHRATE_ERRORS } from '../../shared/hashrate'
import {
  historyData,
  poolData,
  miningLimit,
  miningTtl,
  isHistoryPeriod,
  isPoolPeriod,
  type MiningResource,
  type HistoryPeriod,
  type PoolPeriod,
} from '../../shared/mining'
import { createMonthSource } from './hashrate'
import { miningCache } from './mining-cache'
import { fetchProviderJson } from './provider-json'
import { UpstreamError } from './upstream'
import { jsonResponse } from './response'
import type { PagesFunction } from '@cloudflare/workers-types'

const codes = { ...HASHRATE_ERRORS, MINING_NOT_RELEASED: 503 }
export function miningFailure(code: keyof typeof codes) {
  return jsonResponse(
    { error: { code } },
    codes[code],
    code === 'METHOD_NOT_ALLOWED'
      ? { Allow: 'GET' }
      : code === 'UPSTREAM_RATE_LIMIT'
        ? { 'Retry-After': '600' }
        : {},
  )
}
export function miningUpstreamFailure(event: string, error: unknown) {
  const upstream = error instanceof UpstreamError ? error : undefined
  console.error({
    event,
    category: upstream?.category ?? 'internal',
    providerStatus: upstream?.providerStatus,
  })
  switch (upstream?.category) {
    case 'rate_limit':
      return miningFailure('UPSTREAM_RATE_LIMIT')
    case 'timeout':
      return miningFailure('UPSTREAM_TIMEOUT')
    case 'invalid_data':
    case 'response_too_large':
      return miningFailure('UPSTREAM_INVALID_RESPONSE')
    case 'http':
      if ((upstream.providerStatus ?? 500) < 400) return miningFailure('UPSTREAM_INVALID_RESPONSE')
  }
  return miningFailure('UPSTREAM_UNAVAILABLE')
}
function fetchAnalysis<P extends HistoryPeriod | PoolPeriod, T>(
  resource: MiningResource,
  period: P,
  parse: (raw: unknown, p: P, ms: number) => T,
) {
  const url =
    'https://mempool.space/api/v1/mining/' +
    (resource === 'history' ? 'hashrate' : 'pools') +
    '/' +
    period
  return fetchProviderJson(
    url,
    { Accept: 'application/json' },
    (raw) => {
      const now = Date.now()
      return {
        data: parse(raw, period, now),
        source: 'mempool.space' as const,
        updatedAt: new Date(now).toISOString(),
      }
    },
    miningLimit[resource],
    miningLimit[resource],
  )
}
type Env = { MINING_HISTORY_ENABLED?: string; MINING_POOLS_ENABLED?: string }
export function createAnalysisHandler(
  resource: MiningResource,
  month = createMonthSource(),
): PagesFunction<Env> {
  const history = miningCache(
    (p: HistoryPeriod) =>
      p === '1m' ? month('history') : fetchAnalysis('history', p, historyData),
    (p) => miningTtl('history', p),
  )
  const pools = miningCache(
    (p: PoolPeriod) => fetchAnalysis('pools', p, poolData),
    (p) => miningTtl('pools', p),
  )
  return async ({ request, env }) => {
    if (request.method !== 'GET') return miningFailure('METHOD_NOT_ALLOWED')
    const params = new URL(request.url).searchParams
    const period = params.get('period')
    if ([...params].length !== 1) return miningFailure('INVALID_REQUEST')
    try {
      if (resource === 'history') {
        if (!isHistoryPeriod(period)) return miningFailure('INVALID_REQUEST')
        if (env.MINING_HISTORY_ENABLED !== 'true') return miningFailure('MINING_NOT_RELEASED')
        return jsonResponse(await history(period))
      }
      if (!isPoolPeriod(period)) return miningFailure('INVALID_REQUEST')
      if (env.MINING_POOLS_ENABLED !== 'true') return miningFailure('MINING_NOT_RELEASED')
      return jsonResponse(await pools(period))
    } catch (error) {
      return miningUpstreamFailure('mining_' + resource + '_failure', error)
    }
  }
}

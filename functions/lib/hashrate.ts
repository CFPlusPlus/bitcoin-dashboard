import { HASHRATE_POLICY, hashrateValue, type HashrateResponse } from '../../shared/hashrate'
import { historyData, type HistoryData, type MiningResponse } from '../../shared/mining'
import { marketObject } from '../../shared/market-validation'
import { fetchProviderJson } from './provider-json'
import { UpstreamError } from './upstream'

export const HASHRATE_URL = 'https://mempool.space/api/v1/mining/hashrate/1m'
function currentHashrate(value: unknown, updatedAt: string): HashrateResponse {
  return {
    data: {
      hashesPerSecond: hashrateValue(marketObject(value).currentHashrate),
      estimationBlocks: 1008,
      unit: 'H/s',
    },
    source: 'mempool.space',
    updatedAt,
  }
}
type Month = { current?: HashrateResponse; history?: MiningResponse<HistoryData> }
// Project independently so one missing/invalid field cannot poison the other resource.
// Only a successful projection is reusable. Never retain the raw provider payload.
export function createMonthSource(fetcher?: typeof fetch) {
  let saved: Month = {}
  let pending: Promise<Month> | undefined
  let retryAt = 0
  return async function load<K extends keyof Month>(part: K): Promise<NonNullable<Month[K]>> {
    const hit = saved[part]
    if (hit && Date.now() - Date.parse(hit.updatedAt) < HASHRATE_POLICY.ttlMs) return hit
    if (Date.now() < retryAt) throw new UpstreamError('rate_limit', 429)
    pending ??= fetchProviderJson(
      HASHRATE_URL,
      { Accept: 'application/json' },
      (raw) => {
        const updatedAt = new Date().toISOString()
        const month: Month = {}
        try {
          month.current = currentHashrate(raw, updatedAt)
        } catch {
          /* independent projection */
        }
        try {
          month.history = {
            data: historyData(raw, '1m', Date.parse(updatedAt)),
            updatedAt,
            source: 'mempool.space',
          }
        } catch {
          /* independent projection */
        }
        return month
      },
      HASHRATE_POLICY.rawBytes,
      HASHRATE_POLICY.rawBytes,
      fetcher,
    )
      .then((month) => {
        saved = { ...saved, ...month }
        return month
      })
      .catch((error: unknown) => {
        if (error instanceof UpstreamError && error.category === 'rate_limit')
          retryAt = Date.now() + HASHRATE_POLICY.cooldownMs
        throw error
      })
      .finally(() => {
        pending = undefined
      })
    const result = (await pending)[part]
    if (!result) throw new UpstreamError('invalid_data', 200)
    return result
  }
}
export const sharedMonth = createMonthSource()
export function fetchHashrate(fetcher: typeof fetch = fetch) {
  return createMonthSource(fetcher)('current')
}

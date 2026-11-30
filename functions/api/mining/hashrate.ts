import type { PagesFunction } from '@cloudflare/workers-types'
import { createMonthSource, sharedMonth } from '../../lib/hashrate'
import { miningFailure, miningUpstreamFailure } from '../../lib/mining-analysis'
import { jsonResponse } from '../../lib/response'

type Env = { MINING_HASHRATE_ENABLED?: string }
export function createHashrateHandler(month = createMonthSource()): PagesFunction<Env> {
  return async ({ request, env }) => {
    if (request.method !== 'GET') return miningFailure('METHOD_NOT_ALLOWED')
    if (new URL(request.url).search) return miningFailure('INVALID_REQUEST')
    if (env.MINING_HASHRATE_ENABLED !== 'true') return miningFailure('HASHRATE_NOT_RELEASED')
    try {
      return jsonResponse(await month('current'))
    } catch (error) {
      return miningUpstreamFailure('hashrate_upstream_failure', error)
    }
  }
}
export const onRequest = createHashrateHandler(sharedMonth)

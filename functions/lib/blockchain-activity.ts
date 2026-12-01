import type { PagesFunction } from '@cloudflare/workers-types'
import {
  ACTIVITY_BLOCKS,
  HISTORY_BLOCKS,
  DAY_SECONDS,
  activityPolicy,
  activityTime,
  positiveCount,
  activityHistoryData,
  metricsData,
  type ActivityResource,
} from '../../shared/blockchain-activity'
import { marketObject } from '../../shared/market-validation'
import { number } from '../../shared/bitcoin-number'
import { fetchProviderJson } from './provider-json'
import { miningCache } from './mining-cache'
import { miningFailure, miningUpstreamFailure } from './mining-analysis'
import { UpstreamError } from './upstream'
import { jsonResponse } from './response'

function readRows(raw: unknown, size: number, max: number, now: number) {
  if (!Array.isArray(raw) || raw.length > max) throw Error('Invalid bucket count')
  return raw
    .map((entry) => {
      const r = marketObject(entry)
      if (
        r.bucketSize !== String(size) ||
        typeof r.txCount !== 'string' ||
        !/^[1-9]\d{0,15}$/.test(r.txCount)
      )
        throw Error('Invalid bucket')
      return {
        startHeight: number(r.startHeight),
        timestamp: activityTime(r.avgTimestamp, now),
        transactions: positiveCount(Number(r.txCount)),
      }
    })
    .sort((a, b) => a.startHeight - b.startHeight)
}
type IndexedBlock = ReturnType<typeof readRows>[number]
function calculateMetrics(rows: IndexedBlock[], previous: IndexedBlock[], now: number) {
  if (
    rows.length !== ACTIVITY_BLOCKS ||
    rows.some((r, i) => i > 0 && r.startHeight !== rows[i - 1].startHeight + 1)
  )
    throw Error('Incomplete indexed chain')
  const first = rows[0],
    last = rows[rows.length - 1]
  const intervals = rows.length - 1
  const seconds = last.timestamp - first.timestamp
  const transactions = rows.slice(1).reduce((sum, r) => number(sum + r.transactions), 0)
  // MTP includes the block and its ten predecessors. The chain clock is monotonic
  // even when individual header times repeat or move backwards.
  const chain = [...previous, ...rows]
  const medians = chain.slice(10).map(
    (_, i) =>
      chain
        .slice(i, i + 11)
        .map((r) => r.timestamp)
        .sort((a, b) => a - b)[5],
  )
  if (medians.some((t, i) => i > 0 && t < medians[i - 1])) throw Error('Invalid median time')
  const endMtp = medians[medians.length - 1]
  const startMtp = endMtp - DAY_SECONDS
  const rollingCount =
    medians[0] <= startMtp
      ? medians.reduce(
          (sum, t, i) => (t > startMtp ? number(sum + chain[i + 10].transactions) : sum),
          0,
        )
      : null
  return metricsData(
    {
      startHeight: first.startHeight,
      endHeight: last.startHeight,
      startTime: first.timestamp,
      endTime: last.timestamp,
      intervals,
      transactions,
      secondsPerBlock: seconds / intervals,
      transactionsPerSecond: transactions / seconds,
      rolling: { startMtp, endMtp, transactions: rollingCount },
    },
    now,
  )
}
export function normalizeMetrics(raw: unknown, now: number) {
  const rows = readRows(raw, 1, ACTIVITY_BLOCKS, now)
  return { rows, data: calculateMetrics(rows, [], now) }
}

function previousPage(raw: unknown, height: number, now: number) {
  if (!Array.isArray(raw) || raw.length !== 10) throw Error('Incomplete boundary page')
  const hashes = new Set<string>()
  return raw.map((entry, i) => {
    const b = marketObject(entry)
    if (
      b.height !== height - i ||
      typeof b.id !== 'string' ||
      hashes.has(b.id) ||
      !/^[0-9a-f]{64}$/.test(b.id) ||
      typeof b.previousblockhash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(b.previousblockhash) ||
      (i > 0 && raw[i - 1].previousblockhash !== b.id)
    )
      throw Error('Invalid boundary chain')
    hashes.add(b.id)
    return {
      startHeight: height - i,
      timestamp: activityTime(b.timestamp, now),
      transactions: positiveCount(b.tx_count),
      hash: b.id,
    }
  })
}

async function currentActivity() {
  const deadline = AbortSignal.timeout(8000)
  const snapshot = await fetchProviderJson(
    'https://mempool.space/api/v1/goggles/24h/1',
    { Accept: 'application/json' },
    (raw) => normalizeMetrics(raw, Date.now()),
    32768,
    32768,
    fetch,
    deadline,
  )
  const { rows } = snapshot
  function validated(previous: IndexedBlock[]) {
    try {
      return calculateMetrics(rows, previous, Date.now())
    } catch {
      throw new UpstreamError('invalid_data')
    }
  }
  let data = snapshot.data
  const previous: IndexedBlock[] = []
  // Two overlapping index observations tie the first historical page to the snapshot.
  // Further pages share their boundary hash. Never chase a moving tip.
  let anchor = rows[1]
  let anchorHash: string | undefined
  for (let page = 0; data.rolling.transactions === null && page < 3; page++) {
    const items = await fetchProviderJson(
      'https://mempool.space/api/blocks/' + anchor.startHeight,
      { Accept: 'application/json' },
      (raw) => previousPage(raw, anchor.startHeight, Date.now()),
      65536,
      4096,
      fetch,
      deadline,
    )
    const head = items[0]
    const matches = (a: IndexedBlock, b: IndexedBlock) =>
      a.timestamp === b.timestamp && a.transactions === b.transactions
    if (
      !matches(head, anchor) ||
      (anchorHash && head.hash !== anchorHash) ||
      (!anchorHash && !matches(items[1], rows[0]))
    )
      throw new UpstreamError('invalid_data')
    previous.unshift(...items.slice(anchorHash ? 1 : 2).reverse())
    anchor = items[items.length - 1]
    anchorHash = items[items.length - 1].hash
    data = validated(previous)
  }
  if (deadline.aborted) throw new UpstreamError('timeout')
  return { data, source: 'mempool.space' as const, updatedAt: new Date().toISOString() }
}
export function normalizeActivityHistory(raw: unknown, now: number) {
  return activityHistoryData(
    { blocksPerPoint: HISTORY_BLOCKS, points: readRows(raw, HISTORY_BLOCKS, 96, now) },
    now,
  )
}

type Env = { BLOCKCHAIN_ACTIVITY_ENABLED?: string; BLOCKCHAIN_ACTIVITY_HISTORY_ENABLED?: string }
export function activityHandler(resource: ActivityResource): PagesFunction<Env> {
  const metrics = resource === 'activity'
  const policy = activityPolicy[resource]
  const load = miningCache(
    async () =>
      metrics
        ? currentActivity()
        : fetchProviderJson(
            'https://mempool.space/api/v1/goggles/2y/1008',
            { Accept: 'application/json' },
            (raw) => {
              const now = Date.now()
              return {
                data: normalizeActivityHistory(raw, now),
                updatedAt: new Date(now).toISOString(),
                source: 'mempool.space' as const,
              }
            },
            32_768,
            policy.limit,
          ),
    () => policy.ttl,
  )
  return async ({ request, env }) => {
    if (request.method !== 'GET') return miningFailure('METHOD_NOT_ALLOWED')
    if (new URL(request.url).search || request.body) return miningFailure('INVALID_REQUEST')
    const enabled = metrics
      ? env.BLOCKCHAIN_ACTIVITY_ENABLED
      : env.BLOCKCHAIN_ACTIVITY_HISTORY_ENABLED
    if (enabled !== 'true') return jsonResponse({ error: { code: 'ACTIVITY_NOT_RELEASED' } }, 503)
    try {
      return jsonResponse(await load(resource))
    } catch (error) {
      return miningUpstreamFailure('blockchain_' + resource + '_failure', error)
    }
  }
}

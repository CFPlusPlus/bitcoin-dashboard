import { number, difficulty } from './bitcoin-number'
import { hashrateValue } from './hashrate'
import { marketObject, marketTime } from './market-validation'

export const historyPeriods = ['1m', '3m', '6m', '1y', '2y', 'all'] as const
export const poolPeriods = ['24h', '3d', '1w', '1m', '3m', '1y'] as const
export type HistoryPeriod = (typeof historyPeriods)[number]
export type PoolPeriod = (typeof poolPeriods)[number]
export type Period = HistoryPeriod | PoolPeriod
export type MiningResource = 'history' | 'pools'
export const periodNames: Record<Period, string> = {
  '24h': '24 Stunden',
  '3d': '3 Tage',
  '1w': '1 Woche',
  '1m': '1 Monat',
  '3m': '3 Monate',
  '6m': '6 Monate',
  '1y': '1 Jahr',
  '2y': '2 Jahre',
  all: 'Gesamtverlauf',
}
export function isHistoryPeriod(p: unknown): p is HistoryPeriod {
  return historyPeriods.some((v) => v === p)
}
export function isPoolPeriod(p: unknown): p is PoolPeriod {
  return poolPeriods.some((v) => v === p)
}
export const DAY = 86_400 // All observation times are Unix seconds, UTC.
const genesis = 1231006505
const maxDays = { '1m': 31, '3m': 92, '6m': 184, '1y': 366, '2y': 731 }
export const miningLimit = { history: 1024 * 1024, pools: 128 * 1024 }
export function miningTtl(resource: MiningResource, period: Period) {
  if (resource === 'pools') return (['24h', '3d', '1w'].includes(period) ? 15 : 60) * 60_000
  return (period === '1m' || period === '3m' ? 60 : 360) * 60_000
}
export type MiningResponse<T> = { data: T; updatedAt: string; source: 'mempool.space' }
export type RatePoint = { timestamp: number; avgHashrate: number }
export type DifficultyPoint = { time: number; height: number; difficulty: number }
export type HistoryData = {
  period: HistoryPeriod
  hashrates: RatePoint[]
  difficulty: DifficultyPoint[]
}
export type Pool = { poolId: number; name: string; blockCount: number }
export type PoolData = { period: PoolPeriod; blockCount: number; pools: Pool[] }
function rows(v: unknown, limit: number): unknown[] {
  if (!Array.isArray(v) || v.length > limit) throw new Error('Invalid row count')
  return v
}

export function historyData(
  value: unknown,
  period: HistoryPeriod,
  retrievedMs: number,
): HistoryData {
  const raw = marketObject(value)
  const last = Math.floor(retrievedMs / 1000) + 300
  const first = period === 'all' ? genesis : Math.max(genesis, last - (maxDays[period] + 1) * DAY)
  const time = (v: unknown) => {
    const t = number(v, true, last)
    if (t < first) throw new Error('Observation outside period')
    return t
  }
  const hashrates = rows(raw.hashrates, 16000)
    .map((row) => {
      const r = marketObject(row)
      return {
        timestamp: time(r.timestamp),
        avgHashrate: r.avgHashrate === 0 ? 0 : hashrateValue(r.avgHashrate),
      }
    })
    .sort((a, b) => a.timestamp - b.timestamp)
  const adjustments = rows(raw.difficulty, 4096)
    .map((row) => {
      const r = marketObject(row)
      return { time: time(r.time), height: number(r.height), difficulty: difficulty(r.difficulty) }
    })
    .sort((a, b) => a.time - b.time)
  // One provider record per UTC day. Ambiguous buckets must never be joined or averaged again.
  if (
    hashrates.some(
      (p, i) =>
        i > 0 && Math.floor(p.timestamp / DAY) === Math.floor(hashrates[i - 1].timestamp / DAY),
    ) ||
    adjustments.some(
      (p, i) =>
        i > 0 &&
        (Math.floor(p.time / DAY) === Math.floor(adjustments[i - 1].time / DAY) ||
          p.height <= adjustments[i - 1].height),
    )
  )
    throw new Error('Conflicting history observations')
  // The live all-history response includes zero estimates. A zero conveys no
  // usable network estimate for that day. The chart breaks across absent UTC days.
  return { period, hashrates: hashrates.filter((p) => p.avgHashrate > 0), difficulty: adjustments }
}
export function poolData(value: unknown, period: PoolPeriod): PoolData {
  const raw = marketObject(value)
  const blockCount = number(raw.blockCount)
  const ids = new Set<number>()
  let sum = 0
  const pools = rows(raw.pools, 1024)
    .map((row) => {
      const r = marketObject(row)
      const poolId = number(r.poolId)
      if (
        ids.has(poolId) ||
        typeof r.name !== 'string' ||
        !r.name.trim() ||
        r.name.length > 160 ||
        /\p{Cc}/u.test(r.name)
      )
        throw new Error('Invalid pool identity')
      ids.add(poolId)
      const blocks = number(r.blockCount, true, blockCount)
      sum = number(sum + blocks)
      return { poolId, name: r.name.trim(), blockCount: blocks }
    })
    .sort((a, b) => b.blockCount - a.blockCount || a.poolId - b.poolId)
  if (sum !== blockCount) throw new Error('Inconsistent pool total')
  return { period, blockCount, pools }
}
export function parseMining<T extends HistoryData | PoolData>(
  value: unknown,
  period: T['period'],
  parseData: (v: unknown, p: T['period'], ms: number) => T,
): MiningResponse<T> {
  const raw = marketObject(value)
  const data = marketObject(raw.data)
  if (raw.source !== 'mempool.space' || data.period !== period)
    throw new Error('Invalid resource context')
  const updatedAt = marketTime(raw.updatedAt, Date.now() + 300_000)
  return {
    data: parseData(data, period, Date.parse(updatedAt)),
    source: 'mempool.space',
    updatedAt,
  }
}

import { number } from './bitcoin-number'
import { marketObject, marketTime } from './market-validation'

export const DAY_SECONDS = 86400
export const ACTIVITY_BLOCKS = 144
export const HISTORY_BLOCKS = 1008
export const activityPolicy = {
  activity: { ttl: 10 * 60_000, limit: 4096 },
  history: { ttl: 3_600_000, limit: 32_768 },
}
export type ActivityResource = keyof typeof activityPolicy
export interface ActivityPoint {
  startHeight: number
  timestamp: number
  transactions: number
}
export interface ActivityMetrics {
  startHeight: number
  endHeight: number
  startTime: number
  endTime: number
  intervals: number
  transactions: number
  secondsPerBlock: number
  transactionsPerSecond: number
  rolling: { startMtp: number; endMtp: number; transactions: number | null }
}
export function activityTime(value: unknown, now: number) {
  const t = number(value, true, Math.floor(now / 1000) + 7200)
  if (t < 1231006505) throw Error('Invalid block time')
  return t
}
export function positiveCount(value: unknown) {
  const n = number(value)
  if (!n) throw Error('Invalid count')
  return n
}
export function metricsData(value: unknown, ms: number): ActivityMetrics {
  const v = marketObject(value)
  const startHeight = number(v.startHeight)
  const endHeight = number(v.endHeight)
  const startTime = activityTime(v.startTime, ms)
  const endTime = activityTime(v.endTime, ms)
  const intervals = ACTIVITY_BLOCKS - 1
  const seconds = endTime - startTime
  const transactions = positiveCount(v.transactions)
  const r = marketObject(v.rolling)
  const startMtp = activityTime(r.startMtp, ms)
  const endMtp = activityTime(r.endMtp, ms)
  const count = r.transactions === null ? null : positiveCount(r.transactions)
  if (
    v.intervals !== intervals ||
    endHeight - startHeight !== intervals ||
    seconds <= 0 ||
    transactions < intervals ||
    v.secondsPerBlock !== seconds / intervals ||
    v.transactionsPerSecond !== transactions / seconds ||
    endMtp > endTime ||
    endMtp - startMtp !== DAY_SECONDS
  )
    throw Error('Inconsistent activity window')
  return {
    startHeight,
    endHeight,
    startTime,
    endTime,
    intervals,
    transactions,
    secondsPerBlock: seconds / intervals,
    transactionsPerSecond: transactions / seconds,
    rolling: { startMtp, endMtp, transactions: count },
  }
}
export function activityHistoryData(value: unknown, ms: number) {
  const v = marketObject(value)
  if (v.blocksPerPoint !== HISTORY_BLOCKS || !Array.isArray(v.points) || v.points.length > 96)
    throw Error('Invalid historical resolution')
  const points: ActivityPoint[] = []
  for (const raw of v.points) {
    const row = marketObject(raw)
    const startHeight = number(row.startHeight)
    const timestamp = activityTime(row.timestamp, ms)
    const transactions = positiveCount(row.transactions)
    const prev = points.at(-1)
    if (
      startHeight % HISTORY_BLOCKS ||
      !Number.isSafeInteger(startHeight + HISTORY_BLOCKS - 1) ||
      transactions < HISTORY_BLOCKS ||
      (prev && (startHeight <= prev.startHeight || timestamp <= prev.timestamp))
    )
      throw Error('Invalid historical group')
    points.push({ startHeight, timestamp, transactions })
  }
  return { blocksPerPoint: HISTORY_BLOCKS, points }
}
export function parseActivity<T>(value: unknown, parse: (data: unknown, ms: number) => T) {
  const v = marketObject(value)
  if (v.source !== 'mempool.space') throw Error('Invalid source')
  const updatedAt = marketTime(v.updatedAt, Date.now() + 300_000)
  return { source: 'mempool.space' as const, updatedAt, data: parse(v.data, Date.parse(updatedAt)) }
}

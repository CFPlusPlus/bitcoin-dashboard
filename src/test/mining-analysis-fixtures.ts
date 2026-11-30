import { DAY, type HistoryPeriod, type PoolPeriod } from '../../shared/mining'
// Synthetic and deterministic. Used exclusively by test runners.
export function historyFixture(period: HistoryPeriod, now: number) {
  const days = { '1m': 28, '3m': 89, '6m': 180, '1y': 365, '2y': 729, all: 5000 }[period]
  const start = Math.floor(now / (DAY * 1000)) - days
  const hashrates = Array.from({ length: days }, (_, i) => ({
    timestamp: (start + i) * DAY,
    avgHashrate:
      (220 + (i / days) * 720 + Math.sin(i * 0.13) * 38 + Math.sin(i * 0.37) * 16) * 1e18,
  })).filter((_, i) => i !== Math.floor(days * 0.35))
  const difficulty = Array.from({ length: Math.ceil(days / 14) }, (_, i) => ({
    time: (start + 14 * i) * DAY + 1800,
    height: (120 + i) * 2016,
    difficulty: (32 + (91 * i) / (days / 14) + Math.sin(i * 0.85) * 6) * 1e12,
  }))
  return {
    data: { period, hashrates, difficulty },
    updatedAt: new Date(now).toISOString(),
    source: 'mempool.space' as const,
  }
}
export function poolFixture(period: PoolPeriod, now: number) {
  const factor = { '24h': 1, '3d': 3, '1w': 7, '1m': 30, '3m': 90, '1y': 365 }[period]
  const counts = [45, 32, 23, 12, 9, 7, 5, 4, 3, 2, 1, 1]
  const names = [
    'Nordlicht Mining',
    'Atlas Pool',
    'Meridian Mining',
    'Westend Pool',
    'Polar Hash',
    'Unknown',
    'Terra Mining',
    'Horizont',
    'Gemeinschaftspool mit langem Namen',
    'Aurora',
    'Isar',
    'Solo',
  ]
  const pools = counts.map((count, i) => ({
    poolId: i + 1,
    name: names[i],
    blockCount: count * factor,
  }))
  return {
    data: { period, pools, blockCount: pools.reduce((s, p) => s + p.blockCount, 0) },
    source: 'mempool.space' as const,
    updatedAt: new Date(now).toISOString(),
  }
}

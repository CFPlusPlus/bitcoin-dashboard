import { DAY_SECONDS, HISTORY_BLOCKS } from '../../shared/blockchain-activity'
// Deterministic independent expectations: 143 × 1,440 TX in 143 × 720 s;
// 120 blocks in the half-open 24-hour median-time window.
export function activityFixture(now: number) {
  const endTime = Math.floor(now / 1000) - 900
  return {
    source: 'mempool.space',
    updatedAt: new Date(now).toISOString(),
    data: {
      startHeight: 900000,
      endHeight: 900143,
      startTime: endTime - 143 * 720,
      endTime,
      intervals: 143,
      transactions: 205920,
      secondsPerBlock: 720,
      transactionsPerSecond: 2,
      rolling: {
        startMtp: endTime - 5 * 720 - DAY_SECONDS,
        endMtp: endTime - 5 * 720,
        transactions: 172800,
      },
    },
  }
}
export function activityHistoryFixture(now: number) {
  const points = Array.from({ length: 54 }, (_, i) => ({
    startHeight: (839 + i) * HISTORY_BLOCKS,
    timestamp: Math.floor(now / 1000) - (54 - i) * 7 * DAY_SECONDS + 4 * DAY_SECONDS,
    transactions: 2_742_380 + ((i * 379921) % 1_200_000),
  })).filter((_, i) => i !== 46)
  return {
    source: 'mempool.space',
    updatedAt: new Date(now).toISOString(),
    data: { blocksPerPoint: HISTORY_BLOCKS, points },
  }
}

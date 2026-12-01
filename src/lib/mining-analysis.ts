import { useProviderQuery } from './provider-query'
import {
  historyData,
  miningLimit,
  miningTtl,
  parseMining,
  poolData,
  type HistoryData,
  type PoolData,
  type MiningResource,
  type HistoryPeriod,
  type PoolPeriod,
} from '../../shared/mining'

function useAnalysis<T extends HistoryData | PoolData>(
  resource: MiningResource,
  period: T['period'],
  parse: (raw: unknown, p: T['period'], ms: number) => T,
) {
  return useProviderQuery(
    ['mining', resource, period],
    '/api/mining/' + resource + '?period=' + period,
    miningTtl(resource, period),
    miningLimit[resource],
    (raw) => parseMining(raw, period, parse),
  )
}
export const useMiningHistory = (p: HistoryPeriod) => useAnalysis('history', p, historyData)
export const useMiningPools = (p: PoolPeriod) => useAnalysis('pools', p, poolData)

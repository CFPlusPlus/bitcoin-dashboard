import {
  activityHistoryData,
  metricsData,
  activityPolicy,
  parseActivity,
} from '../../shared/blockchain-activity'
import { useProviderQuery } from './provider-query'
function useActivityResource<T>(
  resource: 'activity' | 'history',
  path: string,
  parse: (raw: unknown, ms: number) => T,
) {
  const { ttl, limit } = activityPolicy[resource]
  return useProviderQuery(['blockchain', resource], '/api/bitcoin/' + path, ttl, limit, (raw) =>
    parseActivity(raw, parse),
  )
}
export const useActivity = () => useActivityResource('activity', 'activity', metricsData)
export const useActivityHistory = () =>
  useActivityResource('history', 'activity-history', activityHistoryData)
export const utcDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'UTC' })
export const utcTime = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { readBoundedText, cancelBody } from '../../functions/lib/upstream'
import { HASHRATE_POLICY } from '../../shared/hashrate'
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

const cooldowns = new WeakMap<QueryClient, Partial<Record<MiningResource, number>>>()
class MiningRequestError extends Error {}
const messages: Record<string, [number, string]> = {
  MINING_NOT_RELEASED: [503, 'Für diese Umgebung noch nicht freigegeben.'],
  UPSTREAM_TIMEOUT: [504, 'Zeitüberschreitung beim Anbieter.'],
  UPSTREAM_UNAVAILABLE: [502, 'Datenanbieter vorübergehend nicht erreichbar.'],
  UPSTREAM_INVALID_RESPONSE: [502, 'Der Anbieter hat ungültige Daten geliefert.'],
}
function miningOptions<T extends HistoryData | PoolData>(
  client: QueryClient,
  resource: MiningResource,
  period: T['period'],
  parse: (raw: unknown, p: T['period'], ms: number) => T,
) {
  const ttl = miningTtl(resource, period)
  const cooldown = () => cooldowns.get(client)?.[resource] ?? 0
  const allowed = () => cooldown() <= Date.now()
  return queryOptions({
    queryKey: ['mining', resource, period],
    queryFn: async ({ signal }) => {
      const limited = 'Abruflimit erreicht. Abrufe pausieren für 10 Minuten.'
      if (!allowed()) throw new MiningRequestError(limited)
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      try {
        const res = await fetch('/api/mining/' + resource + '?period=' + period, {
          signal: deadline,
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
        })
        if (res.status === 429) {
          cancelBody(res)
          cooldowns.set(client, {
            ...cooldowns.get(client),
            [resource]: Date.now() + HASHRATE_POLICY.cooldownMs,
          })
          throw new MiningRequestError(limited)
        }
        if (res.status === 401 || res.status === 403) {
          cancelBody(res)
          throw new MiningRequestError('Zugriff verweigert. Bitte erneut anmelden.')
        }
        if (
          res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
        ) {
          cancelBody(res)
          throw new MiningRequestError('Unerwartetes Antwortformat. Anmeldung prüfen.')
        }
        const raw = JSON.parse(await readBoundedText(res, miningLimit[resource], deadline))
        if (!res.ok) {
          const entry =
            typeof raw?.error?.code === 'string' && Object.hasOwn(messages, raw.error.code)
              ? messages[raw.error.code]
              : undefined
          throw new MiningRequestError(
            entry && entry[0] === res.status ? entry[1] : 'Abruf fehlgeschlagen.',
          )
        }
        return parseMining(raw, period, parse)
      } catch (error) {
        if (signal.aborted || error instanceof MiningRequestError) throw error
        throw new MiningRequestError(
          deadline.aborted
            ? 'Zeitüberschreitung beim Abruf.'
            : 'Ungültige Daten oder Verbindungsfehler.',
        )
      }
    },
    staleTime: (q) =>
      q.state.data
        ? Math.max(0, ttl - (q.state.dataUpdatedAt - Date.parse(q.state.data.updatedAt)))
        : ttl,
    gcTime: Math.max(3_600_000, ttl * 2),
    retry: false,
    refetchOnMount: allowed,
    refetchOnWindowFocus: allowed,
    refetchOnReconnect: (q) => allowed() && (q.state.status === 'error' ? 'always' : true),
    retryOnMount: allowed(),
    refetchIntervalInBackground: false,
    refetchInterval: () => (cooldown() > Date.now() ? cooldown() - Date.now() : ttl),
  })
}
function useAnalysis<T extends HistoryData | PoolData>(
  resource: MiningResource,
  period: T['period'],
  parse: (raw: unknown, p: T['period'], ms: number) => T,
) {
  const client = useQueryClient()
  const query = useQuery(miningOptions(client, resource, period, parse))
  return { ...query, retryAt: cooldowns.get(client)?.[resource] ?? 0 }
}
export const useMiningHistory = (p: HistoryPeriod) => useAnalysis('history', p, historyData)
export const useMiningPools = (p: PoolPeriod) => useAnalysis('pools', p, poolData)

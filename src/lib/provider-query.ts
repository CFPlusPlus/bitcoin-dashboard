import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { readBoundedText, cancelBody } from '../../functions/lib/upstream'
import { HASHRATE_POLICY } from '../../shared/hashrate'
const cooldowns = new WeakMap<QueryClient, Record<string, number>>()
class ProviderRequestError extends Error {}
const messages: Record<string, [number, string]> = {
  ACTIVITY_NOT_RELEASED: [503, 'Für diese Umgebung noch nicht freigegeben.'],
  MINING_NOT_RELEASED: [503, 'Für diese Umgebung noch nicht freigegeben.'],
  UPSTREAM_TIMEOUT: [504, 'Zeitüberschreitung beim Anbieter.'],
  UPSTREAM_UNAVAILABLE: [502, 'Datenanbieter vorübergehend nicht erreichbar.'],
  UPSTREAM_INVALID_RESPONSE: [502, 'Der Anbieter hat ungültige Daten geliefert.'],
}
function providerOptions<T extends { updatedAt: string }>(
  client: QueryClient,
  queryKey: string[],
  path: string,
  ttl: number,
  limit: number,
  parse: (raw: unknown) => T,
) {
  const resource = queryKey.slice(0, 2).join('/')
  const cooldown = () => cooldowns.get(client)?.[resource] ?? 0
  const allowed = () => cooldown() <= Date.now()
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }) => {
      const limited = 'Abruflimit erreicht. Abrufe pausieren für 10 Minuten.'
      if (!allowed()) throw new ProviderRequestError(limited)
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      try {
        const res = await fetch(path, {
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
          throw new ProviderRequestError(limited)
        }
        if (res.status === 401 || res.status === 403) {
          cancelBody(res)
          throw new ProviderRequestError('Zugriff verweigert. Bitte erneut anmelden.')
        }
        if (
          res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
        ) {
          cancelBody(res)
          throw new ProviderRequestError('Unerwartetes Antwortformat. Anmeldung prüfen.')
        }
        const raw = JSON.parse(await readBoundedText(res, limit, deadline))
        if (!res.ok) {
          const entry =
            typeof raw?.error?.code === 'string' && Object.hasOwn(messages, raw.error.code)
              ? messages[raw.error.code]
              : undefined
          throw new ProviderRequestError(
            entry && entry[0] === res.status ? entry[1] : 'Abruf fehlgeschlagen.',
          )
        }
        return parse(raw)
      } catch (error) {
        if (signal.aborted || error instanceof ProviderRequestError) throw error
        throw new ProviderRequestError(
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
export function useProviderQuery<T extends { updatedAt: string }>(
  queryKey: string[],
  path: string,
  ttl: number,
  limit: number,
  parse: (raw: unknown) => T,
) {
  const client = useQueryClient()
  const query = useQuery(providerOptions(client, queryKey, path, ttl, limit, parse))
  return { ...query, retryAt: cooldowns.get(client)?.[queryKey.slice(0, 2).join('/')] ?? 0 }
}

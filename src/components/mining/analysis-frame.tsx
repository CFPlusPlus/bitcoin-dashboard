import { useSyncExternalStore, type ReactNode } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { Card, CardTitle } from '@/components/ui/card'
import { formatTime } from '@/lib/bitcoin'
import { useMarketClock } from '@/lib/market'
import { miningTtl, periodNames, type MiningResource, type Period } from '../../../shared/mining'

const subscribeOnline = (notify: () => void) => onlineManager.subscribe(notify)
const isOnline = () => onlineManager.isOnline()
type QueryState = {
  data?: { updatedAt: string }
  error: Error | null
  isFetching: boolean
  isPending: boolean
  fetchStatus: string
  retryAt: number
  refetch: () => Promise<unknown>
}
export function AnalysisFrame<P extends Period>({
  resource,
  title,
  detail,
  period,
  periods,
  select,
  query,
  children,
}: {
  resource: MiningResource
  title: string
  detail: string
  period: P
  periods: readonly P[]
  select: (p: P) => void
  query: QueryState
  children: ReactNode
}) {
  const now = useMarketClock()
  const online = useSyncExternalStore(subscribeOnline, isOnline)
  const paused = !online || query.fetchStatus === 'paused'
  const saved = query.data
  const stale =
    saved && (query.error || now - Date.parse(saved.updatedAt) >= 2 * miningTtl(resource, period))
  const state = paused
    ? 'Offline · Abruf pausiert'
    : stale
      ? 'Veraltet · Letzter erfolgreicher Abruf'
      : query.isFetching
        ? saved
          ? 'Aktualisierung läuft …'
          : 'Daten werden geladen …'
        : query.error
          ? 'Abruf fehlgeschlagen'
          : 'Daten verfügbar'
  const id = 'mining-' + resource
  return (
    <Card className="mining-study col-span-12" aria-labelledby={id}>
      <header className="market-history-head">
        <div>
          <CardTitle id={id}>{title}</CardTitle>
          <p className="mining-note">{detail}</p>
        </div>
        <div className="market-ranges" role="group" aria-label={'Zeitraum für ' + title}>
          {periods.map((p) => (
            <button type="button" key={p} aria-pressed={period === p} onClick={() => select(p)}>
              {periodNames[p]}
            </button>
          ))}
        </div>
      </header>
      <div className="mining-state" role="status">
        <span
          className="resource-badge"
          data-state={paused ? 'offline' : stale ? 'stale' : undefined}
        >
          {state}
        </span>
        {query.error && <span className="resource-warning">{query.error.message}</span>}
      </div>
      {saved ? (
        children
      ) : (
        <div className={'mining-empty ' + resource} aria-busy={query.isFetching}>
          {paused
            ? 'Daten können nach der Wiederverbindung geladen werden.'
            : query.isPending
              ? 'Warte auf ' + title + ' …'
              : 'Keine Daten für diesen Zeitraum verfügbar.'}
        </div>
      )}
      <footer className="mining-study-footer">
        <p className="mining-note">
          mempool.space · {periodNames[period]}
          {saved && (
            <>
              {' '}
              · Abgerufen am <time dateTime={saved.updatedAt}>{formatTime(saved.updatedAt)}</time>
            </>
          )}
        </p>
        <button
          type="button"
          className="mining-control"
          disabled={paused || query.isFetching || query.retryAt > now}
          onClick={() => void query.refetch()}
        >
          {query.error ? 'Abruf wiederholen' : 'Aktualisieren'}
        </button>
      </footer>
    </Card>
  )
}

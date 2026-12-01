import { useSyncExternalStore, useState, useMemo, lazy, Suspense } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { activityPolicy, DAY_SECONDS, HISTORY_BLOCKS } from '../../../shared/blockchain-activity'
import { useActivity, useActivityHistory, utcDate, utcTime } from '@/lib/activity'
import { formatNumber as n } from '@/lib/bitcoin'
import { useMarketClock } from '@/lib/market'
import { ErrorBoundary } from '@/components/error-boundary'
import { ComponentLoadError } from '@/lib/component-load-error'
const Chart = lazy(() =>
  import('./activity-chart').catch((e: unknown) => {
    throw new ComponentLoadError(e)
  }),
)
const subscribeOnline = (cb: () => void) => onlineManager.subscribe(cb)
const isOnline = () => onlineManager.isOnline()

function ActivityStatus({
  query,
  ttl,
}: {
  query: ReturnType<typeof useActivity> | ReturnType<typeof useActivityHistory>
  ttl: number
}) {
  const online = useSyncExternalStore(subscribeOnline, isOnline)
  const now = useMarketClock()
  const saved = query.data
  const paused = !online || query.fetchStatus === 'paused'
  const stale = saved && (query.isError || now - Date.parse(saved.updatedAt) >= 2 * ttl)
  return (
    <div className="activity-status analysis-meta">
      <p role="status">
        {paused
          ? 'Offline · Abruf pausiert'
          : stale
            ? 'Veraltet · '
            : query.isFetching
              ? saved
                ? 'Aktualisierung läuft …'
                : 'Warte auf Aktivitätsdaten …'
              : ''}
        {saved && (
          <>
            {' '}
            mempool.space · Abruf{' '}
            <time dateTime={saved.updatedAt}>
              {utcTime.format(Date.parse(saved.updatedAt))} UTC
            </time>
          </>
        )}
        {query.error && <span className="resource-warning block">{query.error.message}</span>}
      </p>
      <button
        className="mining-control"
        disabled={paused || query.isFetching || query.retryAt > now}
        onClick={() => void query.refetch()}
      >
        {query.error ? 'Abruf wiederholen' : 'Aktualisieren'}
      </button>
    </div>
  )
}
export function ActivityMetrics() {
  const query = useActivity()
  const data = query.data?.data
  const now = useMarketClock()
  const rounded = Math.round(data?.secondsPerBlock ?? 0)
  return (
    <section className="activity-metrics" aria-label="Bestätigte Netzwerkaktivität">
      <dl>
        <div>
          <dt>Ø Blockzeit</dt>
          <dd>{data ? Math.floor(rounded / 60) + ' Min. ' + (rounded % 60) + ' Sek.' : '—'}</dd>
          <dd className="analysis-meta">143 Blockintervalle · langfristiges Ziel etwa 10 Min.</dd>
        </div>
        <div>
          <dt>Ø Transaktionsdurchsatz</dt>
          <dd>{data ? n(data.transactionsPerSecond, 2) + ' TX/s' : '—'}</dd>
          <dd className="analysis-meta">Bestätigte Transaktionen über dieselben Intervalle</dd>
        </div>
        <div>
          <dt>Transaktionen in 24 Stunden</dt>
          <dd>{data?.rolling.transactions != null ? n(data.rolling.transactions) : '—'}</dd>
          <dd className="analysis-meta">
            {data?.rolling.transactions === null
              ? '24-Stunden-Fenster unvollständig'
              : 'Rollierendes Fenster nach Median-Blockzeit'}
          </dd>
        </div>
      </dl>
      {data && now - data.endTime * 1000 > 2 * 3_600_000 && (
        <p className="resource-warning">
          Der jüngste indexierte Block liegt mehr als zwei Stunden zurück.
        </p>
      )}
      {data && (
        <details>
          <summary>Beobachtungsfenster</summary>
          <p>
            Block {n(data.startHeight)} bis {n(data.endHeight)} ·{' '}
            {utcTime.format(data.startTime * 1000)} bis {utcTime.format(data.endTime * 1000)} UTC.
            Die {n(data.transactions)} Transaktionen stammen aus den Blöcken nach dem Startblock.
          </p>
          <p>
            24 Stunden vom {utcTime.format(data.rolling.startMtp * 1000)} bis{' '}
            {utcTime.format(data.rolling.endMtp * 1000)} UTC. Jeder Block zählt zum Median seines
            Zeitstempels und der zehn Vorgänger. Coinbase ist enthalten.
          </p>
        </details>
      )}
      <ActivityStatus query={query} ttl={activityPolicy.activity.ttl} />
    </section>
  )
}
export function ActivityHistory() {
  const [days, select] = useState(30)
  const query = useActivityHistory()
  const saved = query.data
  const end = saved ? Date.parse(saved.updatedAt) : 0
  const start = end - days * DAY_SECONDS * 1000
  const points = useMemo(
    () =>
      saved?.data.points.filter((p) => p.timestamp * 1000 >= start && p.timestamp * 1000 <= end) ??
      [],
    [saved, start, end],
  )
  const gaps = points.some(
    (p, i) => i > 0 && p.startHeight !== points[i - 1].startHeight + HISTORY_BLOCKS,
  )
  return (
    <section className="activity-history" aria-labelledby="activity-title">
      <header className="market-history-head">
        <div>
          <h2 className="section-title" id="activity-title">
            Transaktionsaktivität
          </h2>
          <p className="analysis-meta">
            Bestätigte Transaktionen je 1.008 Blöcke · Position nach mittlerem Blockzeitpunkt (UTC)
          </p>
        </div>
        <div className="market-ranges" role="group" aria-label="Zeitraum der Transaktionsaktivität">
          {[30, 90, 365].map((d) => (
            <button type="button" key={d} aria-pressed={days === d} onClick={() => select(d)}>
              {d === 365 ? '1 Jahr' : d + ' Tage'}
            </button>
          ))}
        </div>
      </header>
      {points.length ? (
        <>
          <ErrorBoundary scope="chart" key={days}>
            <Suspense fallback={<div className="activity-empty">Diagramm wird geladen …</div>}>
              <Chart points={points} start={start} end={end} />
            </Suspense>
          </ErrorBoundary>
          {gaps && <p className="analysis-meta">Im dargestellten Verlauf fehlen Blockgruppen.</p>}
          <details>
            <summary>Exakte Werte anzeigen</summary>
            <table>
              <thead>
                <tr>
                  <th>Mittlerer Zeitpunkt (UTC)</th>
                  <th>Blockhöhen</th>
                  <th>Transaktionen</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.startHeight}>
                    <td>{utcTime.format(p.timestamp * 1000)}</td>
                    <td>
                      {n(p.startHeight)}–{n(p.startHeight + HISTORY_BLOCKS - 1)}
                    </td>
                    <td>{n(p.transactions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <p className="analysis-meta">
            Letzter Gruppenmittelpunkt am{' '}
            {utcDate.format(points[points.length - 1].timestamp * 1000)} UTC. Jede Säule umfasst
            eine abgeschlossene Blockgruppe. Tageswerte sind für diesen Zeitraum nicht verfügbar.
          </p>
        </>
      ) : (
        <div className="activity-empty">
          {query.isPending
            ? 'Warte auf den Verlauf …'
            : saved
              ? 'Keine vollständige Blockgruppe im gewählten Zeitraum.'
              : 'Verlaufsdaten fehlen.'}
        </div>
      )}
      <ActivityStatus query={query} ttl={activityPolicy.history.ttl} />
    </section>
  )
}

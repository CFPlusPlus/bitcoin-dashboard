import { lazy, Suspense, useState } from 'react'
import { ErrorBoundary } from '@/components/error-boundary'
import { ComponentLoadError } from '@/lib/component-load-error'
import { useMiningHistory } from '@/lib/mining-analysis'
import { difficultyLabel, rateLabel } from '@/lib/mining-display'
import { historyPeriods, type HistoryPeriod } from '../../../shared/mining'
import { AnalysisFrame } from './analysis-frame'
const Chart = lazy(() =>
  import('./history-chart').catch((e: unknown) => {
    throw new ComponentLoadError(e)
  }),
)
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'UTC' })
export default function MiningHistory() {
  const [period, select] = useState<HistoryPeriod>('1y')
  const query = useMiningHistory(period)
  const data = query.data?.data
  const rate = data?.hashrates.at(-1)
  const diff = data?.difficulty.at(-1)
  return (
    <AnalysisFrame
      title="Hashrate & Difficulty"
      resource="history"
      detail="Geschätzte Netzwerkleistung und historische Mining-Schwierigkeit"
      period={period}
      periods={historyPeriods}
      select={select}
      query={query}
    >
      {data && (
        <>
          <dl className="mining-observations">
            {[
              ['Netzwerk-Hashrate', rate && rateLabel(rate.avgHashrate), rate?.timestamp],
              ['Difficulty', diff && difficultyLabel(diff.difficulty), diff?.time],
            ].map(([title, value, time]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>
                  {value ?? '—'}
                  <p className="mining-note">
                    {typeof time === 'number'
                      ? 'Letzte Beobachtung · ' + day.format(time * 1000) + ' UTC'
                      : 'Keine Beobachtung im Zeitraum'}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
          {rate || diff ? (
            <ErrorBoundary scope="chart" key={period}>
              <Suspense
                fallback={<div className="mining-empty history">Diagramm wird geladen …</div>}
              >
                <Chart data={data} />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <p className="mining-empty history">Keine historischen Beobachtungen im Zeitraum.</p>
          )}
          <p className="mining-note">
            Hashrate als Tagesschätzung in Hashes pro Sekunde. Difficulty ist dimensionslos (1 T =
            10¹²). Stufen verbinden aufeinanderfolgende Anpassungen auf Tagesbasis. Lücken bleiben
            offen.
          </p>
        </>
      )}
    </AnalysisFrame>
  )
}

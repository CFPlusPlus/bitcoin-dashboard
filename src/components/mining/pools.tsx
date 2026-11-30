import { useState } from 'react'
import { formatNumber } from '@/lib/bitcoin'
import { useMiningPools } from '@/lib/mining-analysis'
import { rankedPools, shareLabel } from '@/lib/mining-display'
import { poolPeriods, type PoolData, type PoolPeriod } from '../../../shared/mining'
import { AnalysisFrame } from './analysis-frame'

function Ranking({ data }: { data: PoolData }) {
  const [expanded, setExpanded] = useState(false)
  const { rows, grouped } = rankedPools(data, expanded)
  return (
    <>
      <p className="mining-total">
        <strong>{formatNumber(data.blockCount)}</strong> beobachtete Blöcke
      </p>
      {data.blockCount ? (
        <ol className="mining-ranking" aria-label="Pools nach gefundenen Blöcken">
          {rows.map((p) => (
            <li key={p.key}>
              <strong>{p.name}</strong>
              <span className="mining-bar" aria-hidden="true">
                <i style={{ width: (p.blocks / data.blockCount) * 100 + '%' }} />
              </span>
              <span>{shareLabel(p.blocks, data.blockCount)}</span>
              <span>
                {formatNumber(p.blocks)} {p.blocks === 1 ? 'Block' : 'Blöcke'}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mining-note">Keine Blöcke im Auswertungszeitraum.</p>
      )}
      {(expanded || grouped > 0) && (
        <button
          className="mining-control"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Kompakte Rangliste' : 'Alle Pools anzeigen'}
        </button>
      )}
    </>
  )
}
export default function MiningPools() {
  const [period, select] = useState<PoolPeriod>('1w')
  const query = useMiningPools(period)
  return (
    <AnalysisFrame
      title="Mining-Pools"
      resource="pools"
      detail="Verteilung der gefundenen Bitcoin-Blöcke"
      period={period}
      periods={poolPeriods}
      select={select}
      query={query}
    >
      {query.data && <Ranking key={period} data={query.data.data} />}
      <p className="mining-note">
        Blockanteile beziehen sich auf alle erfassten Blöcke einschließlich unbekannter Zuordnungen.
        Sie schätzen den Hashrate-Anteil nur näherungsweise. Kurze Zeiträume schwanken stärker.
      </p>
    </AnalysisFrame>
  )
}

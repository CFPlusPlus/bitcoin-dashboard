import { useMemo, useState } from 'react'
import ChartCanvas, { type ChartToken } from '@/components/chart-canvas'
import { difficultyLabel, historyLines, rateLabel } from '@/lib/mining-display'
import { DAY, periodNames, type HistoryData } from '../../../shared/mining'

const date = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})
const shortDate = new Intl.DateTimeFormat('de-DE', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})
export default function MiningChart({ data }: { data: HistoryData }) {
  const lines = useMemo(() => historyLines(data), [data])
  const start = Math.min(lines.rate[0]?.[0] ?? Infinity, lines.diff[0]?.[0] ?? Infinity)
  const end = Math.max(
    lines.rate.at(-1)?.[0] ?? -Infinity,
    lines.diff.at(-1)?.[0] ?? -Infinity,
    start + DAY * 1000,
  )
  const [scale, setScale] = useState(1)
  const [position, setPosition] = useState(100)
  const span = (end - start) / scale
  const min = start + ((end - start - span) * position) / 100
  const max = min + span
  const description = useMemo(() => {
    const range = (points: [number, number | null][], format: (v: number) => string) => {
      let low = Infinity
      let high = -Infinity
      for (const [time, value] of points) {
        if (value === null || time < min || time > max) continue
        low = Math.min(low, value)
        high = Math.max(high, value)
      }
      return Number.isFinite(low) ? format(low) + ' bis ' + format(high) : 'keine Beobachtung'
    }
    return (
      'Hashrate und Difficulty · ' +
      periodNames[data.period] +
      ' · ' +
      date.format(min) +
      ' bis ' +
      date.format(max) +
      ' UTC. Geschätzte Hashrate im Ausschnitt: ' +
      range(lines.rate, rateLabel) +
      '. Difficulty in Tagesstufen: ' +
      range(lines.diff, difficultyLabel) +
      '.'
    )
  }, [data.period, lines, min, max])
  const option = useMemo(
    () => (token: ChartToken) => {
      const ink = token('foreground-secondary')
      const edge = token('border')
      const label = {
        color: ink,
        fontFamily: token('font-technical'),
        fontSize: 11,
        hideOverlap: true,
      }
      return {
        animation: false,
        useUTC: true,
        aria: {
          enabled: true,
          label: { description },
        },
        grid: [
          { top: '10%', bottom: '56%', left: 84, right: 16 },
          { top: '61%', bottom: '9%', left: 84, right: 16 },
        ],
        textStyle: { fontFamily: token('font-technical'), color: ink },
        axisPointer: { link: [{ xAxisIndex: 'all' }] },
        xAxis: [0, 1].map((i) => ({
          type: 'time',
          gridIndex: i,
          min,
          max,
          splitNumber: 4,
          axisLine: { lineStyle: { color: edge } },
          axisLabel: {
            ...label,
            show: i === 1,
            formatter: (v: number) =>
              span > 120 * DAY * 1000 ? shortDate.format(v) : date.format(v).slice(0, 5),
          },
          axisTick: { show: false },
        })),
        yAxis: [rateLabel, difficultyLabel].map((format, i) => ({
          type: 'value',
          gridIndex: i,
          scale: true,
          splitNumber: 3,
          name: i === 0 ? 'Hashrate' : 'Difficulty',
          nameLocation: 'end',
          nameTextStyle: { color: ink, align: 'right' },
          axisLabel: { ...label, formatter: format },
          splitLine: { lineStyle: { color: edge } },
        })),
        tooltip: {
          trigger: 'axis',
          renderMode: 'richText',
          confine: true,
          triggerOn: 'mousemove|click',
          backgroundColor: token('surface'),
          borderColor: edge,
          textStyle: { color: token('foreground') },
          formatter: (params: unknown) => {
            if (!Array.isArray(params)) return ''
            return params
              .flatMap((p) =>
                Array.isArray(p.value) && Number.isFinite(p.value[1])
                  ? [
                      date.format(p.value[0]) +
                        ' UTC · ' +
                        (p.seriesIndex === 0
                          ? 'Hashrate ' + rateLabel(p.value[1])
                          : 'Difficulty ' + difficultyLabel(p.value[1])),
                    ]
                  : [],
              )
              .join('\n')
          },
        },
        series: [lines.rate, lines.diff].map((points, i) => ({
          type: 'line',
          name: i === 0 ? 'Hashrate' : 'Difficulty',
          xAxisIndex: i,
          yAxisIndex: i,
          data: points,
          step: i === 1 ? 'end' : false,
          smooth: false,
          connectNulls: false,
          showSymbol: i === 1 || points.length < 100,
          symbol: 'circle',
          symbolSize: i === 1 ? 4 : 2,
          itemStyle: { color: token(i === 0 ? 'accent' : 'data-secondary') },
          lineStyle: { width: 2 },
        })),
      }
    },
    [lines, min, max, span, description],
  )
  return (
    <div className="mining-chart">
      <ChartCanvas option={option} label={description} />
      <div className="mining-zoom" role="group" aria-label="Gemeinsamer Diagrammausschnitt">
        <button
          className="mining-control"
          disabled={scale >= 8}
          onClick={() => setScale(scale * 2)}
        >
          Vergrößern
        </button>
        <label>
          Position{' '}
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={position}
            disabled={scale === 1}
            onChange={(e) => setPosition(Number(e.target.value))}
          />
        </label>
        <button
          className="mining-control"
          disabled={scale === 1}
          onClick={() => {
            setScale(1)
            setPosition(100)
          }}
        >
          Zoom zurücksetzen
        </button>
        <p className="mining-window">
          {date.format(min)} – {date.format(max)} UTC
        </p>
      </div>
    </div>
  )
}

import { useMemo } from 'react'
import { use as registerECharts } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import ChartCanvas, { type ChartToken } from '@/components/chart-canvas'
import { type ActivityPoint, HISTORY_BLOCKS } from '../../../shared/blockchain-activity'
import { utcDate, utcTime } from '@/lib/activity'
import { formatNumber as n } from '@/lib/bitcoin'
registerECharts([BarChart])
const compact = new Intl.NumberFormat('de-DE', { notation: 'compact' })
export default function ActivityChart({
  points,
  start,
  end,
}: {
  points: ActivityPoint[]
  start: number
  end: number
}) {
  const label =
    'Bestätigte Transaktionen je 1.008 Blöcke vom ' +
    utcDate.format(start) +
    ' bis ' +
    utcDate.format(end) +
    ' UTC. Exakte Werte in der Tabelle.'
  const option = useMemo(
    () => (token: ChartToken) => ({
      animation: false,
      useUTC: true,
      aria: { enabled: true, label: { description: label } },
      grid: { left: 60, right: 20, top: 25, bottom: 35 },
      xAxis: {
        type: 'time',
        min: start,
        max: end,
        splitNumber: 4,
        axisLabel: {
          color: token('foreground-secondary'),
          hideOverlap: true,
          formatter: (ms: number) =>
            new Date(ms).toLocaleDateString('de-DE', {
              day: '2-digit',
              month: '2-digit',
              timeZone: 'UTC',
            }),
        },
        axisLine: { lineStyle: { color: token('border') } },
      },
      yAxis: {
        type: 'value',
        min: 0,
        splitNumber: 4,
        axisLabel: {
          color: token('foreground-secondary'),
          formatter: (v: number) => compact.format(v),
        },
        splitLine: { lineStyle: { color: token('border') } },
      },
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove|click',
        renderMode: 'richText',
        confine: true,
        backgroundColor: token('surface'),
        borderColor: token('border'),
        textStyle: { color: token('foreground') },
        formatter: (p: { dataIndex: number }) => {
          const r = points[p.dataIndex]
          return (
            utcTime.format(r.timestamp * 1000) +
            ' UTC\nBlock ' +
            n(r.startHeight) +
            '–' +
            n(r.startHeight + HISTORY_BLOCKS - 1) +
            '\n' +
            n(r.transactions) +
            ' Transaktionen'
          )
        },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 48,
          itemStyle: { color: token('data-secondary'), borderRadius: [3, 3, 0, 0] },
          data: points.map((p) => [p.timestamp * 1000, p.transactions]),
        },
      ],
    }),
    [points, start, end, label],
  )
  return <ChartCanvas option={option} label={label} />
}

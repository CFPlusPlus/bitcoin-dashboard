import { DAY, type HistoryData, type PoolData } from '../../shared/mining'

const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const scientific = new Intl.NumberFormat('de-DE', {
  notation: 'scientific',
  maximumFractionDigits: 1,
})
export function rateLabel(rate: number) {
  const units = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s', 'ZH/s']
  const index = Math.max(0, Math.min(units.length - 1, Math.floor(Math.log10(rate) / 3) || 0))
  return decimal.format(rate / 1000 ** index) + ' ' + units[index]
}
export function difficultyLabel(value: number) {
  if (value >= 1e18) return scientific.format(value)
  return value >= 1e12 ? decimal.format(value / 1e12) + ' T' : decimal.format(value)
}
export function shareLabel(blocks: number, total: number) {
  const percent = total ? (blocks / total) * 100 : 0
  return percent > 0 && percent < 0.01 ? '< 0,01 %' : decimal.format(percent) + ' %'
}
export function rankedPools(data: PoolData, expanded: boolean) {
  const rows = data.pools.map((p) => ({
    key: String(p.poolId),
    name: p.name === 'Unknown' ? 'Unbekannte Zuordnung' : p.name,
    blocks: p.blockCount,
    unknown: p.name === 'Unknown',
  }))
  const known = rows.filter((p) => !p.unknown)
  if (expanded || known.length <= 9) return { rows, grouped: 0 }
  const tail = known.slice(8)
  const grouped = {
    key: 'others',
    name: 'Weitere Pools (' + tail.length + ')',
    blocks: tail.reduce((n, p) => n + p.blocks, 0),
    unknown: false,
  }
  return {
    rows: [...known.slice(0, 8), ...rows.filter((p) => p.unknown), grouped].sort(
      (a, b) => b.blocks - a.blocks,
    ),
    grouped: tail.length,
  }
}
export function historyLines(data: HistoryData) {
  type Line = [number, number | null][]
  const rate: Line = []
  const diff: Line = []
  data.hashrates.forEach((p, i) => {
    const day = Math.floor(p.timestamp / DAY)
    if (i && day - Math.floor(data.hashrates[i - 1].timestamp / DAY) > 1)
      rate.push([(day - 1) * DAY * 1000, null])
    rate.push([p.timestamp * 1000, p.avgHashrate])
  })
  data.difficulty.forEach((p, i) => {
    const dayMs = Math.floor(p.time / DAY) * DAY * 1000
    const prev = data.difficulty[i - 1]
    if (
      prev &&
      (p.height % 2016 !== 0 || prev.height % 2016 !== 0 || p.height - prev.height !== 2016)
    )
      diff.push([dayMs - 1, null])
    diff.push([dayMs, p.difficulty])
  })
  return { rate, diff }
}

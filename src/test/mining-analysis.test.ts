import { describe, it, expect } from 'vitest'
import {
  DAY,
  historyData,
  parseMining,
  poolData,
  historyPeriods,
  poolPeriods,
  isHistoryPeriod,
  isPoolPeriod,
  miningTtl,
} from '../../shared/mining'
import {
  difficultyLabel,
  rateLabel,
  rankedPools,
  shareLabel,
  historyLines,
} from '@/lib/mining-display'
import { historyFixture, poolFixture } from './mining-analysis-fixtures'
const now = Date.parse('2026-11-20T12:00Z')
const raw = historyFixture('1y', now).data
const point = raw.hashrates[0]
const adjustment = raw.difficulty[0]
describe('mining contracts and presentation', () => {
  it.each(historyPeriods)('validates both independent time series for %s', (p) => {
    const fixture = historyFixture(p, now)
    expect(isHistoryPeriod(p)).toBe(true)
    expect(parseMining(fixture, p, historyData)).toEqual(fixture)
    expect(
      historyData({ ...fixture.data, hashrates: [...fixture.data.hashrates].reverse() }, p, now),
    ).toEqual(fixture.data)
  })
  it.each(poolPeriods)('validates distinct pools for %s', (p) => {
    const fixture = poolFixture(p, now)
    expect(isPoolPeriod(p)).toBe(true)
    expect(parseMining(fixture, p, poolData)).toEqual(fixture)
  })
  it.each(['__proto__', '5d', '', null, 'ALL'])('rejects unsupported periods %#', (p) => {
    expect(isHistoryPeriod(p) || isPoolPeriod(p)).toBe(false)
  })
  it.each([NaN, Infinity, -1, 1e31, '42', null])('rejects malformed H/s %#', (v) => {
    expect(() =>
      historyData({ ...raw, hashrates: [{ ...point, avgHashrate: v }] }, '1y', now),
    ).toThrow()
  })
  it.each([0, 0.5, Infinity, -1, 1e100, '42'])('rejects invalid difficulty %#', (v) => {
    expect(() =>
      historyData({ ...raw, difficulty: [{ ...adjustment, difficulty: v }] }, '1y', now),
    ).toThrow()
  })
  it.each([null, point.timestamp * 1000, 1, now / 1000 + 600, point.timestamp + 0.5])(
    'validates Unix seconds and requested window %#',
    (timestamp) => {
      expect(() =>
        historyData({ ...raw, hashrates: [{ ...point, timestamp }] }, '1y', now),
      ).toThrow()
    },
  )
  it('accepts an empty or partial series, preserves extremes and gaps including zero provider estimates', () => {
    const hashrates = [
      point,
      { ...point, timestamp: point.timestamp + DAY, avgHashrate: 0 },
      { ...point, timestamp: point.timestamp + DAY * 2, avgHashrate: 1e29 },
    ]
    const data = historyData({ hashrates, difficulty: [] }, '1y', now)
    expect(data.hashrates).toEqual([hashrates[0], hashrates[2]])
    expect(historyLines(data).rate).toEqual([
      [point.timestamp * 1000, point.avgHashrate],
      [(point.timestamp + DAY) * 1000, null],
      [hashrates[2].timestamp * 1000, 1e29],
    ])
    expect(historyData({ hashrates: [], difficulty: [] }, '1m', now).hashrates).toEqual([])
    expect(() => historyData({ hashrates: [] }, '1m', now)).toThrow()
  })
  it('preserves irregular adjustment times and breaks across missing or aggregated epochs', () => {
    const data = historyData(
      { hashrates: [], difficulty: [raw.difficulty[3], raw.difficulty[0], raw.difficulty[1]] },
      '1y',
      now,
    )
    expect(historyLines(data).diff.map((p) => p[1])).toEqual([
      raw.difficulty[0].difficulty,
      raw.difficulty[1].difficulty,
      null,
      raw.difficulty[3].difficulty,
    ])
  })
  it.each([
    { ...raw, hashrates: [point, point] },
    { ...raw, difficulty: [adjustment, adjustment] },
    { ...raw, hashrates: Array(16001) },
    { ...raw, difficulty: Array(4097) },
  ])('rejects duplicates and oversized arrays %#', (value) => {
    expect(() => historyData(value, '1y', now)).toThrow()
  })
  it('rejects mismatched envelope, retrieval time, source and period', () => {
    const f = historyFixture('1y', now)
    for (const invalid of [
      { ...f, updatedAt: 'yesterday' },
      { ...f, source: 'other' },
      { ...f, data: { ...f.data, period: 'all' } },
    ])
      expect(() => parseMining(invalid, '1y', historyData)).toThrow()
  })
  const pool = { poolId: 1, name: 'Unknown', blockCount: 1 }
  it.each([
    { pools: [pool], blockCount: 2 },
    { pools: [pool, pool], blockCount: 2 },
    { pools: [{ ...pool, name: '' }], blockCount: 1 },
    { pools: [{ ...pool, blockCount: -1 }], blockCount: 1 },
    { pools: [{ ...pool, blockCount: 0.5 }], blockCount: 1 },
    { pools: [], blockCount: Infinity },
    { pools: Array(1025), blockCount: 0 },
  ])('rejects ambiguous or inconsistent pools %#', (data) => {
    expect(() => poolData(data, '1w')).toThrow()
  })
  it('ranks blocks, keeps unknown visible, groups the known tail without changing the denominator', () => {
    const f = poolFixture('1w', now).data
    const d = poolData({ ...f, pools: [...f.pools].reverse() }, '1w')
    const compact = rankedPools(d, false)
    expect(compact.grouped).toBe(3)
    expect(compact.rows.find((r) => r.key === 'others')?.blocks).toBe(28)
    expect(compact.rows.find((r) => r.unknown)?.blocks).toBe(49)
    expect(compact.rows.reduce((sum, r) => sum + r.blocks, 0)).toBe(d.blockCount)
    expect(rankedPools(d, true).rows).toHaveLength(f.pools.length)
    expect(poolData({ pools: [], blockCount: 0 }, '1w').pools).toEqual([])
  })
  it('formats rounding, small shares and mining scales in German', () => {
    expect(shareLabel(1, 3)).toBe('33,33 %')
    expect(shareLabel(1, 100000)).toBe('< 0,01 %')
    expect(shareLabel(0, 0)).toBe('0 %')
    expect(rateLabel(9250)).toBe('9,25 kH/s')
    expect(rateLabel(1.05e21)).toBe('1,05 ZH/s')
    expect(difficultyLabel(145.2e12)).toBe('145,2 T')
    expect(difficultyLabel(1)).toBe('1')
    expect(miningTtl('history', 'all')).toBeGreaterThan(miningTtl('history', '1m'))
  })
})

import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
  focusManager,
} from '@tanstack/react-query'
import { act, cleanup, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import MiningHistory from '@/components/mining/history'
import MiningPools from '@/components/mining/pools'
import { historyFixture, poolFixture } from './mining-analysis-fixtures'
import { miningTtl } from '../../shared/mining'
vi.mock('@/components/mining/history-chart', () => ({ default: () => <div>Testdiagramm</div> }))
let client: QueryClient
function setup() {
  client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MiningHistory />
      <MiningPools />
    </QueryClientProvider>,
  )
  return {
    history: within(screen.getByRole('region', { name: 'Hashrate & Difficulty' })),
    pools: within(screen.getByRole('region', { name: 'Mining-Pools' })),
  }
}
afterEach(() => {
  cleanup()
  client?.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
})
it.each([
  [503, 'MINING_NOT_RELEASED', 'noch nicht freigegeben'],
  [504, 'UPSTREAM_TIMEOUT', 'Zeitüberschreitung'],
  [502, 'UPSTREAM_INVALID_RESPONSE', 'ungültige Daten'],
  [502, 'UPSTREAM_UNAVAILABLE', 'nicht erreichbar'],
  [403, '', 'Zugriff verweigert'],
] as const)(
  'isolates pool HTTP %s %s and retries using the selected period',
  async (status, code, message) => {
    let failed = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path.includes('/history')
          ? Response.json(historyFixture('1y', Date.now()))
          : failed
            ? Response.json({ error: { code } }, { status })
            : Response.json(poolFixture('1w', Date.now())),
      ),
    )
    const { history, pools } = setup()
    expect(await pools.findByText(new RegExp(message))).toBeInTheDocument()
    expect(await history.findByText('Testdiagramm')).toBeInTheDocument()
    failed = false
    await userEvent.click(pools.getByRole('button', { name: 'Abruf wiederholen' }))
    expect(await pools.findByText('Unbekannte Zuordnung')).toBeInTheDocument()
  },
)
it('shows valid empty responses with their own retrieval dates', async () => {
  const stamp = new Date().toISOString()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      Response.json({
        updatedAt: stamp,
        source: 'mempool.space',
        data: path.includes('/history')
          ? { period: '1y', hashrates: [], difficulty: [] }
          : { period: '1w', blockCount: 0, pools: [] },
      }),
    ),
  )
  const { history, pools } = setup()
  expect(
    await history.findByText('Keine historischen Beobachtungen im Zeitraum.'),
  ).toBeInTheDocument()
  expect(await pools.findByText('Keine Blöcke im Auswertungszeitraum.')).toBeInTheDocument()
  expect(history.queryByText('Testdiagramm')).not.toBeInTheDocument()
  expect(pools.queryByRole('list')).not.toBeInTheDocument()
  expect(document.querySelectorAll('time')).toHaveLength(2)
})
it('shares the pools cooldown across periods and recovers without another provider request during the pause', async () => {
  let calls = 0
  const fetcher = vi.fn(async (path: string) => {
    if (path.includes('/history')) return Response.json(historyFixture('1y', Date.now()))
    if (++calls === 1) return Response.json({}, { status: 429 })
    return Response.json(poolFixture('3d', Date.now()))
  })
  vi.stubGlobal('fetch', fetcher)
  const { pools, history } = setup()
  await pools.findByText(/Abruflimit/)
  expect(pools.getByRole('button', { name: 'Abruf wiederholen' })).toBeDisabled()
  await userEvent.click(pools.getByRole('button', { name: '3 Tage' }))
  await pools.findByText(/Abruflimit/)
  expect(calls).toBe(1)
  expect(await history.findByText('Testdiagramm')).toBeInTheDocument()
  const after = Date.now() + 600001
  vi.spyOn(Date, 'now').mockReturnValue(after)
  try {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['mining', 'pools', '3d'] })
    })
    expect(await pools.findByText('Unbekannte Zuordnung')).toBeInTheDocument()
    expect(calls).toBe(2)
  } finally {
    vi.restoreAllMocks()
  }
})
it('warns about retrieval age and retains the last valid pool data when refresh JSON is invalid', async () => {
  const saved = poolFixture('1w', Date.now() - 2 * miningTtl('pools', '1w'))
  let fail = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path.includes('/history')
        ? Response.json(historyFixture('1y', Date.now()))
        : fail
          ? new Response('invalid', { headers: { 'Content-Type': 'application/json' } })
          : Response.json(saved),
    ),
  )
  const { pools } = setup()
  await pools.findByText('Veraltet · Letzter erfolgreicher Abruf')
  fail = true
  await userEvent.click(pools.getByRole('button', { name: 'Aktualisieren' }))
  await pools.findByText(/Ungültige Daten/)
  expect(pools.getByText('Unbekannte Zuordnung')).toBeInTheDocument()
  await waitFor(() => expect(client.getQueryData(['mining', 'pools', '1w'])).toEqual(saved))
})

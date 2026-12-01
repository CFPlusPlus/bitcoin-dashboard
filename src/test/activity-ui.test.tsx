import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, it, expect, vi } from 'vitest'
import { ActivityHistory, ActivityMetrics } from '@/components/blockchain/activity'
import { activityFixture, activityHistoryFixture } from './activity-fixtures'
vi.mock('@/components/blockchain/activity-chart', () => ({
  default: () => <div>Verlaufsdiagramm</div>,
}))
let client: QueryClient
function setup() {
  client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <ActivityMetrics />
      <ActivityHistory />
    </QueryClientProvider>,
  )
  return within(screen.getByRole('region', { name: 'Transaktionsaktivität' }))
}
afterEach(() => {
  cleanup()
  client?.clear()
  vi.unstubAllGlobals()
})
it.each([
  [403, '', 'Zugriff verweigert'],
  [503, 'ACTIVITY_NOT_RELEASED', 'noch nicht freigegeben'],
  [504, 'UPSTREAM_TIMEOUT', 'Zeitüberschreitung'],
  [502, 'UPSTREAM_INVALID_RESPONSE', 'ungültige Daten'],
  [429, 'UPSTREAM_RATE_LIMIT', 'Abruflimit'],
] as const)(
  'isolates history status %i and respects retry policy',
  async (status, code, message) => {
    let ok = false
    const fetcher = vi.fn(async (path: string) =>
      path.endsWith('history') && !ok
        ? Response.json({ error: { code } }, { status })
        : Response.json(
            path.endsWith('history')
              ? activityHistoryFixture(Date.now())
              : activityFixture(Date.now()),
          ),
    )
    vi.stubGlobal('fetch', fetcher)
    const history = setup()
    expect(await history.findByText(new RegExp(message))).toBeInTheDocument()
    expect(screen.getByText('172.800')).toBeInTheDocument()
    const retry = history.getByRole('button', { name: 'Abruf wiederholen' })
    if (status === 429) {
      expect(retry).toBeDisabled()
      await userEvent.click(history.getByRole('button', { name: '1 Jahr' }))
      expect(fetcher).toHaveBeenCalledTimes(2)
    } else {
      ok = true
      await userEvent.click(retry)
      expect(await history.findByText('Verlaufsdiagramm')).toBeInTheDocument()
    }
  },
)
it('displays partial 24h coverage, German fractional throughput and empty history', async () => {
  const data = activityFixture(Date.now())
  const tx = data.data.transactions + 143 * 360
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(
      path.endsWith('history')
        ? { ...data, data: { blocksPerPoint: 1008, points: [] } }
        : {
            ...data,
            data: {
              ...data.data,
              transactions: tx,
              transactionsPerSecond: tx / (143 * 720),
              rolling: { ...data.data.rolling, transactions: null },
            },
          },
    ),
  )
  const history = setup()
  expect(
    await history.findByText('Keine vollständige Blockgruppe im gewählten Zeitraum.'),
  ).toBeInTheDocument()
  expect(screen.getByText('24-Stunden-Fenster unvollständig')).toBeInTheDocument()
  expect(screen.getByText('2,5 TX/s')).toBeInTheDocument()
  expect(screen.queryByText('0 Transaktionen')).not.toBeInTheDocument()
})

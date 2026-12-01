import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { it, expect, vi } from 'vitest'
import { ActivityHistory } from '@/components/blockchain/activity'
import { activityHistoryFixture } from './activity-fixtures'
vi.mock('@/components/blockchain/activity-chart', () => {
  throw Error('private chunk')
})
it('keeps exact history values available when the chart import fails', async () => {
  const client = new QueryClient()
  client.setQueryData(['blockchain', 'history'], activityHistoryFixture(Date.now()))
  const v = render(
    <QueryClientProvider client={client}>
      <ActivityHistory />
    </QueryClientProvider>,
  )
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Anwendungskomponente konnte nicht geladen werden')
  expect(alert).not.toHaveTextContent('private chunk')
  expect(screen.getByText('Exakte Werte anzeigen')).toBeInTheDocument()
  v.unmount()
  client.clear()
})

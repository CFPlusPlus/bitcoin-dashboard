import { lazy, Suspense } from 'react'
import { ComponentLoadError } from '@/lib/component-load-error'
import { PageHeading } from '@/components/dashboard'
import { DifficultyAdjustment } from '@/components/mining/difficulty-adjustment'
import { MiningFundamentals } from '@/components/mining/fundamentals'
import { ErrorBoundary } from '@/components/error-boundary'
import '@/styles/mining.css'

function failedImport(cause: unknown): never {
  throw new ComponentLoadError(cause)
}
const MiningHistory = lazy(() => import('@/components/mining/history').catch(failedImport))
const MiningPools = lazy(() => import('@/components/mining/pools').catch(failedImport))

export default function Mining() {
  return (
    <>
      <PageHeading
        title="Netzwerk & Mining"
        description="Rechenleistung, Mining und das Bitcoin-Angebot."
        sourceLabel="Netzwerk · mempool.space · Subventionsmodell"
      />
      <DifficultyAdjustment />
      <ErrorBoundary scope="card">
        <MiningFundamentals />
      </ErrorBoundary>
      <div className="dashboard-grid mining-studies">
        <ErrorBoundary scope="card" className="col-span-12">
          <Suspense
            fallback={
              <div className="mining-empty history col-span-12">Historie wird geladen …</div>
            }
          >
            <MiningHistory />
          </Suspense>
        </ErrorBoundary>
        <ErrorBoundary scope="card" className="col-span-12">
          <Suspense
            fallback={
              <div className="mining-empty pools col-span-12">Mining-Pools werden geladen …</div>
            }
          >
            <MiningPools />
          </Suspense>
        </ErrorBoundary>
      </div>
    </>
  )
}

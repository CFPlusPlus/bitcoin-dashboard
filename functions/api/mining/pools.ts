import { createAnalysisHandler } from '../../lib/mining-analysis'
import { sharedMonth } from '../../lib/hashrate'

export const onRequest = createAnalysisHandler('pools', sharedMonth)

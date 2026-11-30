import { HASHRATE_POLICY } from '../../shared/hashrate'
import { UpstreamError } from './upstream'

// Callers restrict keys to their finite allowlist. Cached entries contain public normalized data.
export function miningCache<K, T extends { updatedAt: string }>(
  fetchValue: (key: K) => Promise<T>,
  ttl: (key: K) => number,
) {
  const entries = new Map<K, T>()
  const pending = new Map<K, Promise<T>>()
  let retryAt = 0
  return (key: K) => {
    const saved = entries.get(key)
    if (saved && Date.now() - Date.parse(saved.updatedAt) < ttl(key)) return Promise.resolve(saved)
    if (Date.now() < retryAt) return Promise.reject(new UpstreamError('rate_limit', 429))
    const active = pending.get(key)
    if (active) return active
    const request = fetchValue(key)
      .then((result) => {
        entries.set(key, result)
        return result
      })
      .catch((error: unknown) => {
        if (error instanceof UpstreamError && error.category === 'rate_limit')
          retryAt = Date.now() + HASHRATE_POLICY.cooldownMs
        throw error
      })
      .finally(() => pending.delete(key))
    pending.set(key, request)
    return request
  }
}

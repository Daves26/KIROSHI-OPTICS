// Bounded persistent cache shared by the TMDB and AniList clients.
const TTL = 30 * 60 * 1000
const MAX_ENTRIES = 100
const inFlight = new Map<string, Promise<unknown>>()

// Keep only expiry times in memory. An external write invalidates the index.
const expirations = new Map<string, Map<string, number>>()
window.addEventListener('storage', ({ key }) => {
  for (const prefix of expirations.keys()) {
    if (!key || key.startsWith(prefix + '_')) expirations.delete(prefix)
  }
})

export function readCache<T>(prefix: string, key: string): T | null {
  try {
    const storageKey = `${prefix}_${key}`
    const raw = localStorage.getItem(storageKey)
    if (!raw) return null
    const item = JSON.parse(raw) as { data: T; expires: number }
    if (!Number.isFinite(item.expires) || Date.now() >= item.expires) {
      expirations.get(prefix)?.delete(storageKey)
      localStorage.removeItem(storageKey)
      return null
    }
    return item.data
  } catch {
    return null
  }
}

export function writeCache(prefix: string, key: string, data: unknown): void {
  try {
    let keys = expirations.get(prefix)
    if (!keys) {
      keys = new Map()
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i)
        if (!name?.startsWith(prefix + '_')) continue
        try {
          keys.set(name, JSON.parse(localStorage.getItem(name) || '').expires)
        } catch {
          keys.set(name, 0)
        }
      }
      expirations.set(prefix, keys)
    }
    const now = Date.now()
    const storageKey = prefix + '_' + key
    for (const [name, expires] of keys) {
      if (!Number.isFinite(expires) || expires <= now) {
        localStorage.removeItem(name)
        keys.delete(name)
      }
    }
    const excess = keys.size + Number(!keys.has(storageKey)) - MAX_ENTRIES
    if (excess > 0) {
      const oldest = [...keys].filter(([name]) => name !== storageKey).sort((a, b) => a[1] - b[1])
      for (const [name] of oldest.slice(0, excess)) {
        localStorage.removeItem(name)
        keys.delete(name)
      }
    }
    const expires = now + TTL
    localStorage.setItem(storageKey, JSON.stringify({ data, expires }))
    keys.set(storageKey, expires)
  } catch {
    // Storage may be disabled or full; network responses still work.
  }
}

export async function cachedRequest<T>(prefix: string, key: string, load: () => Promise<T>, previousKey = key): Promise<T> {
  const cached = readCache<T>(prefix, key) ?? (previousKey !== key ? readCache<T>(prefix, previousKey) : null)
  if (cached != null) return cached
  const name = prefix + '_' + key
  const pending = inFlight.get(name)
  if (pending) return pending as Promise<T>
  const request = load().then(data => {
    // A stale response must not repopulate the cache after an explicit clear.
    if (inFlight.get(name) === request) writeCache(prefix, key, data)
    return data
  }).finally(() => {
    if (inFlight.get(name) === request) inFlight.delete(name)
  })
  inFlight.set(name, request)
  return request
}

export function clearCachePrefix(prefix: string): void {
  expirations.delete(prefix)
  for (const name of inFlight.keys()) {
    if (name.startsWith(prefix + '_')) inFlight.delete(name)
  }
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith(`${prefix}_`)) localStorage.removeItem(key)
  }
}

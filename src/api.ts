// ═══════════════════════════════════════
// API LAYER — TMDB calls with caching
// ═══════════════════════════════════════

import { TMDB_BASE, TMDB_TOKEN, CACHE_KEY } from './constants.js'
import { readCache, writeCache, clearCachePrefix } from './cache.js'

// ── Cache helpers ─────────────────────
export function getCached<T = unknown>(key: string): T | null {
  return readCache<T>(CACHE_KEY, key)
}

export function setCache(key: string, data: unknown): void {
  writeCache(CACHE_KEY, key, data)
}

export function clearCache(): void {
  inFlight.clear()
  clearCachePrefix(CACHE_KEY)
}

// ── Token validation ──────────────────
export function validateToken(): boolean {
  if (!TMDB_TOKEN) {
    console.error('[KIROSHI] TMDB token is missing. Set VITE_TMDB_ACCESS_TOKEN in .env')
    return false
  }
  if (TMDB_TOKEN === 'undefined' || TMDB_TOKEN === '') {
    console.error('[KIROSHI] TMDB token is invalid')
    return false
  }
  return true
}

// ── TMDB requests ─────────────────────
const MAX_RETRIES = 2
const RETRY_DELAY_MS = 1000
const MAX_RETRY_WAIT_MS = 10000
const REQUEST_TIMEOUT_MS = 15000

// Home, category pages and reopened details can request the same resource at once.
const inFlight = new Map<string, Promise<unknown>>()

async function fetchAttempt<T>(url: URL): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', Authorization: `Bearer ${TMDB_TOKEN}` },
    })
    return response.ok
      ? { ok: true, data: await response.json() as T }
      : { ok: false, response }
  } catch (error) {
    if (controller.signal.aborted) throw new Error('TMDB_TIMEOUT: Request timed out')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function retryWaitMs(retryAfter: string | null, fallback: number): number {
  if (!retryAfter) return fallback
  const value = retryAfter.trim()
  if (/^\d+$/.test(value)) return Number(value) * 1000
  const date = Date.parse(value)
  return /[a-z]/i.test(value) && Number.isFinite(date) ? Math.max(0, date - Date.now()) : fallback
}

async function tmdbWithRetry<T>(url: URL): Promise<T> {
  for (let retries = 0; ; retries++) {
    const result = await fetchAttempt<T>(url)
    if (result.ok) return result.data

    const { response } = result
    if (response.status === 401) throw new Error('TMDB_401: Invalid or expired token')

    let waitMs = RETRY_DELAY_MS * (retries + 1)
    if (response.status === 429) {
      waitMs = retryWaitMs(response.headers.get('Retry-After'), waitMs)
      // Do not retry earlier than requested, or keep the view waiting indefinitely.
      if (retries === MAX_RETRIES || waitMs > MAX_RETRY_WAIT_MS) {
        throw new Error('TMDB_429: Rate limit exceeded. Try again later.')
      }
      window.dispatchEvent(new CustomEvent('ratelimit', {
        detail: { waitMs, retries, source: 'tmdb' },
      }))
    } else if (retries === MAX_RETRIES) {
      throw new Error(`TMDB ${response.status}: Failed after ${MAX_RETRIES + 1} attempts`)
    }

    await new Promise(resolve => setTimeout(resolve, waitMs))
  }
}

export async function tmdb<T = unknown>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<T> {
  const url = new URL(TMDB_BASE + path)
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)))
  const previousKey = url.toString()
  url.searchParams.sort()
  const key = url.toString()

  const cached = getCached<T>(key) ?? (previousKey !== key ? getCached<T>(previousKey) : null)
  if (cached != null) return cached

  const pending = inFlight.get(key)
  if (pending) return pending as Promise<T>

  const request = tmdbWithRetry<T>(url).then(data => {
    // A request started before clearing the cache must not recreate cleared data.
    if (inFlight.get(key) === request) setCache(key, data)
    return data
  }).finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key)
  })
  inFlight.set(key, request)
  return request
}

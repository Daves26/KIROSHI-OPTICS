import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCached, setCache, clearCache, validateToken, tmdb } from './api'

// Set the test token before the API module reads it from import.meta.env.
vi.hoisted(() => {
  vi.stubEnv('VITE_TMDB_ACCESS_TOKEN', 'test-token')
})

// Mock localStorage using vi.fn() properly
const localStorageStore: Record<string, string> = {}
const localStorageMock = {
  getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
  setItem: vi.fn((key: string, value: string) => { localStorageStore[key] = value }),
  removeItem: vi.fn((key: string) => { delete localStorageStore[key] }),
  clear: vi.fn(() => { Object.keys(localStorageStore).forEach(k => delete localStorageStore[k]) }),
  key: vi.fn((index: number) => Object.keys(localStorageStore)[index] ?? null),
  get length() { return Object.keys(localStorageStore).length }
}
global.localStorage = localStorageMock as Storage

// Mock fetch
const fetchMock = vi.fn()
global.fetch = fetchMock

function response<T>(data: T) {
  return { ok: true, json: async () => data }
}

function deferred<T>() {
  let resolve!: (data: T) => void
  const promise = new Promise<T>(finish => { resolve = finish })
  return { promise, resolve }
}

describe('api.ts', () => {
  afterAll(() => vi.unstubAllEnvs())
  afterEach(() => vi.useRealTimers())

  beforeEach(() => {
    localStorageMock.clear()
    fetchMock.mockReset()
  })

  describe('getCached', () => {
    it('returns null if key does not exist', () => {
      expect(getCached('nonexistent')).toBeNull()
    })

    it('returns null if cache is expired', () => {
      const expiredItem = { data: 'old', expires: Date.now() - 1000 }
      localStorageStore['kiroshi_api_cache_test'] = JSON.stringify(expiredItem)
      expect(getCached('test')).toBeNull()
    })

    it('returns cached data if not expired', () => {
      const validItem = { data: { foo: 'bar' }, expires: Date.now() + 60000 }
      localStorageStore['kiroshi_api_cache_mykey'] = JSON.stringify(validItem)
      expect(getCached('mykey')).toEqual({ foo: 'bar' })
    })
  })

  describe('setCache', () => {
    it('stores data with expiration', () => {
      setCache('testkey', { id: 1, name: 'test' })
      const stored = JSON.parse(localStorageStore['kiroshi_api_cache_testkey']!)
      expect(stored.data).toEqual({ id: 1, name: 'test' })
      expect(stored.expires).toBeGreaterThan(Date.now())
    })
  })

  describe('clearCache', () => {
    it('calls localStorage.removeItem for kiroshi keys', () => {
      localStorageStore.kiroshi_api_cache_test = JSON.stringify({ data: 1, expires: Date.now() + 1000 })
      clearCache()
      expect(localStorageStore.kiroshi_api_cache_test).toBeUndefined()
    })
  })

  describe('validateToken', () => {
    it('returns true when token is valid', () => {
      // Token is 'test-token' from the mock
      expect(validateToken()).toBe(true)
    })
  })

  describe('tmdb', () => {
    it('returns data from API on success', async () => {
      const mockData = { results: [{ id: 1, title: 'Test' }] }
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockData)
      })

      const result = await tmdb('/movie/popular')
      expect(result).toEqual(mockData)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('retries on 500 error', async () => {
      vi.useFakeTimers()
      fetchMock
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ results: [] })
        })

      const result = tmdb('/tv/popular')
      await vi.runAllTimersAsync()
      expect(await result).toEqual({ results: [] })
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('throws error on 401', async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 })

      await expect(tmdb('/movie/1')).rejects.toThrow('TMDB_401')
    })

    it('throws error on 429 after retries', async () => {
      vi.useFakeTimers()
      fetchMock
        .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => null } })
        .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => null } })
        .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => null } })

      const result = expect(tmdb('/movie/1')).rejects.toThrow('TMDB_429')
      await vi.runAllTimersAsync()
      await result
    })

    it('returns cached data without fetching', async () => {
      const cachedData = { results: [{ id: 42 }] }
      const url = `https://api.themoviedb.org/3/movie/popular?page=1&include_adult=false`
      const validItem = { data: cachedData, expires: Date.now() + 60000 }
      localStorageStore[`kiroshi_api_cache_${url}`] = JSON.stringify(validItem)

      const result = await tmdb('/movie/popular', { page: 1, include_adult: false })
      expect(result).toEqual(cachedData)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('shares identical in-flight requests, including equivalent parameter order, but not distinct pages', async () => {
      const first = deferred<ReturnType<typeof response<{ page: number }>>>()
      fetchMock.mockReturnValueOnce(first.promise).mockResolvedValueOnce(response({ page: 2 }))
      const a = tmdb('/movie/popular', { page: 1, include_adult: false })
      const b = tmdb('/movie/popular', { include_adult: false, page: 1 })
      const c = tmdb('/movie/popular', { page: 2, include_adult: false })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      first.resolve(response({ page: 1 }))
      expect(await Promise.all([a, b, c])).toEqual([{ page: 1 }, { page: 1 }, { page: 2 }])
      expect(await tmdb('/movie/popular', { page: 1, include_adult: false })).toEqual({ page: 1 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('shares one retry and one rate-limit notification per identical request', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
      const notify = vi.fn()
      window.addEventListener('ratelimit', notify)
      try {
        fetchMock
          .mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ 'Retry-After': 'Thu, 01 Jan 2026 00:00:02 GMT' }) })
          .mockResolvedValueOnce(response({ id: 42 }))
        const results = Promise.all([tmdb('/movie/42'), tmdb('/movie/42')])
        await vi.advanceTimersByTimeAsync(1999)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(notify).toHaveBeenCalledTimes(1)
        expect(notify.mock.calls[0]?.[0].detail).toEqual({ waitMs: 2000, retries: 0, source: 'tmdb' })
        await vi.advanceTimersByTimeAsync(1)
        expect(await results).toEqual([{ id: 42 }, { id: 42 }])
        expect(fetchMock).toHaveBeenCalledTimes(2)
      } finally {
        window.removeEventListener('ratelimit', notify)
      }
    })

    it('surfaces a long rate limit instead of retrying earlier than requested', async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '120' }) })
      await expect(tmdb('/movie/4')).rejects.toThrow('TMDB_429')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('times out while reading stalled JSON and lets a later call start a fresh request', async () => {
      vi.useFakeTimers()
      fetchMock
        .mockImplementationOnce((_url: URL, { signal }: RequestInit) => Promise.resolve({
          ok: true,
          json: () => new Promise((_resolve, reject) => {
            signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
          }),
        }))
        .mockResolvedValueOnce(response({ id: 7 }))
      const rejected = Promise.all([
        expect(tmdb('/movie/7')).rejects.toThrow('TMDB_TIMEOUT'),
        expect(tmdb('/movie/7')).rejects.toThrow('TMDB_TIMEOUT'),
      ])
      await vi.runAllTimersAsync()
      await rejected
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(await tmdb('/movie/7')).toEqual({ id: 7 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('does not repopulate a cleared cache or delete a newer request when an old response arrives', async () => {
      const stale = deferred<ReturnType<typeof response<{ title: string }>>>()
      const fresh = deferred<ReturnType<typeof response<{ title: string }>>>()
      fetchMock.mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise)
      const a = tmdb('/movie/8')
      clearCache()
      const b = tmdb('/movie/8')
      stale.resolve(response({ title: 'Old' }))
      expect(await a).toEqual({ title: 'Old' })
      expect(localStorageMock.length).toBe(0)
      const c = tmdb('/movie/8')
      fresh.resolve(response({ title: 'New' }))
      expect(await Promise.all([b, c])).toEqual([{ title: 'New' }, { title: 'New' }])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })
})

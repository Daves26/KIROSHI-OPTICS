import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCachePrefix, readCache, writeCache } from './cache.js'

describe('persistent cache', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  it('expires responses without removing data in another namespace', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    writeCache('tmdb', '1', { title: 'Movie' })
    writeCache('anilist', '1', { title: 'Anime' })
    clearCachePrefix('anilist')
    expect(readCache('tmdb', '1')).toEqual({ title: 'Movie' })
    vi.advanceTimersByTime(31 * 60 * 1000)
    expect(readCache('tmdb', '1')).toBeNull()
  })

  it('bounds each API cache to 100 responses', () => {
    for (let i = 0; i < 105; i++) writeCache('tmdb', String(i), i)
    const keys = Object.keys(localStorage).filter(key => key.startsWith('tmdb_'))
    expect(keys).toHaveLength(100)
    expect(readCache('tmdb', '104')).toBe(104)
  })

  it('does not read previous responses on each new write', () => {
    writeCache('slow', 'first', { results: [1] })
    const read = vi.spyOn(localStorage, 'getItem')
    try {
      for (let i = 0; i < 20; i++) writeCache('slow', String(i), i)
      expect(read).not.toHaveBeenCalled()
    } finally {
      read.mockRestore()
    }
  })

  it('honors cache changes in another tab and preserves updated entries at capacity', () => {
    vi.useFakeTimers()
    writeCache('tabs', 'first', 1)
    localStorage.setItem('tabs_second', JSON.stringify({ data: 2, expires: Date.now() + 100 }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'tabs_second' }))
    for (let i = 0; i < 98; i++) writeCache('tabs', String(i), i)
    writeCache('tabs', 'first', 42)
    expect(readCache('tabs', 'second')).toBe(2)
    writeCache('tabs', 'new', 3)
    expect(readCache('tabs', 'second')).toBeNull()
    expect(readCache('tabs', 'first')).toBe(42)
    expect(localStorage.length).toBe(100)
  })
})

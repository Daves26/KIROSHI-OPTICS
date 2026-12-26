/// <reference types="vitest/globals" />
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { LS_SOURCE_KEY } from './constants'

// Mock localStorage
const localStorageStore: Record<string, string> = {}
const localStorageMock = {
  getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
  setItem: vi.fn((key: string, value: string) => { localStorageStore[key] = value }),
  removeItem: vi.fn((key: string) => { delete localStorageStore[key] }),
  clear: vi.fn(() => { Object.keys(localStorageStore).forEach(k => delete localStorageStore[k]) }),
  key: vi.fn((index: number) => Object.keys(localStorageStore)[index] ?? null),
  get length() { return Object.keys(localStorageStore).length },
}
global.localStorage = localStorageMock as unknown as Storage

// Mock window.dispatchEvent
global.window = {
  dispatchEvent: vi.fn(() => true),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
} as any

import {
  getFavorites,
  toggleFavorite,
  isFavorite,
  removeFavoriteWithUndo,
  clearFavorites,
  getContinueWatching, historyEntry, hideFromContinueWatching,
  saveContinueWatching,
  removeFromContinueWatching,
  getActiveSource,
  setActiveSource,
} from './state'

describe('state.ts', () => {
  beforeEach(() => {
    Object.keys(localStorageStore).forEach(k => delete localStorageStore[k])
    vi.clearAllMocks()
  })

  it('hides a card without erasing progress and restores it on playback', () => {
    const item = { id: '9', tmdbId: 9, title: 'Movie', media_type: 'movie' as const }
    saveContinueWatching({ ...item, currentTime: 10, duration: 40, progress: 25 })
    expect(hideFromContinueWatching('9')).toBe(true)
    expect(getContinueWatching()).toEqual([])
    expect(historyEntry('9')?.currentTime).toBe(10)
    saveContinueWatching(item)
    expect(getContinueWatching()[0]?.progress).toBe(25)
  })

  it('restores the original saved order while retaining later additions', () => {
    const item = { id: 1, title: 'A', media_type: 'movie' as const }
    toggleFavorite(item)
    toggleFavorite({ ...item, id: 2 })
    const restore = removeFavoriteWithUndo(item)
    toggleFavorite({ ...item, id: 3 })
    expect(restore).toBeTypeOf('function')
    restore!()
    expect(Object.values(getFavorites()).map(i => i.id)).toEqual([1,2,3])
  })

  describe('Favorites', () => {
    it('keeps identical IDs from different catalogs separate', () => {
      const movie = { id: 42, title: 'Movie', media_type: 'movie' as const }
      const anime = { id: 42, title: 'Anime', media_type: 'anime' as const }
      toggleFavorite(movie)
      toggleFavorite(anime)
      expect(Object.keys(getFavorites())).toEqual(['tmdb:movie:42', 'anilist:anime:42'])
      removeFavoriteWithUndo(movie)
      expect(isFavorite(anime)).toBe(true)
    })

    it('migrates legacy numeric keys without losing media types', () => {
      localStorageStore['kiroshi_favs'] = JSON.stringify({ 42: { id: 42, title: 'Old series', media_type: 'tv' } })
      expect(getFavorites()['tmdb:tv:42']?.title).toBe('Old series')
      expect(JSON.parse(localStorageStore['kiroshi_favs']!)).toHaveProperty('tmdb:tv:42')
    })
    it('returns empty object when no favorites exist', () => {
      expect(getFavorites()).toEqual({})
    })

    it('adds and removes a favorite item', () => {
      const item = { id: 123, title: 'Test Movie', media_type: 'movie' as const }

      // Add
      const added = toggleFavorite(item)
      expect(added).toBe(true)
      expect(isFavorite(item)).toBe(true)

      // Remove
      const removed = toggleFavorite(item)
      expect(removed).toBe(false)
      expect(isFavorite(item)).toBe(false)
    })

    it('dispatches storage event on toggle', () => {
      const item = { id: 456, title: 'Test', media_type: 'tv' as const }
      toggleFavorite(item)
      expect(window.dispatchEvent).toHaveBeenCalledWith(expect.any(Event))
    })

    it('removeFavoriteWithUndo returns an undo action when item exists', () => {
      const item = { id: 789, title: 'Test', media_type: 'movie' as const }
      toggleFavorite(item)

      expect(removeFavoriteWithUndo(item)).toBeTypeOf('function')
      expect(isFavorite(item)).toBe(false)
    })

    it('removeFavoriteWithUndo returns null when item does not exist', () => {
      expect(removeFavoriteWithUndo({ id: 999, media_type: 'movie' })).toBeNull()
    })

    it('clearFavorites removes all favorites', () => {
      toggleFavorite({ id: 1, title: 'A', media_type: 'movie' as const })
      toggleFavorite({ id: 2, title: 'B', media_type: 'tv' as const })

      clearFavorites()
      expect(getFavorites()).toEqual({})
    })
  })

  describe('Continue Watching', () => {
    const movie = { id: '1', tmdbId: 1, title: 'Movie', media_type: 'movie' as const, watchedAt: 1 }

    it.each(['{', 'null', '[]'])('recovers from invalid history %s on the next save', raw => {
      localStorageStore.kiroshi_watching = raw
      expect(getContinueWatching()).toEqual([])
      saveContinueWatching(movie)
      expect(getContinueWatching()[0]?.id).toBe(movie.id)
    })

    it('keeps valid titles when another saved entry is damaged', () => {
      localStorageStore.kiroshi_watching = JSON.stringify({
        1: movie, bad: null, broken: { ...movie, id: 'broken', poster_path: 123 },
      })
      expect(getContinueWatching()).toEqual([movie])
    })

    it('leaves saved history intact when the read or write fails', () => {
      localStorageStore.kiroshi_watching = JSON.stringify({ 1: movie })
      localStorageMock.getItem.mockImplementationOnce(() => { throw new Error('Unavailable') })
      saveContinueWatching({ ...movie, id: '2' })
      expect(localStorageMock.setItem).not.toHaveBeenCalled()
      localStorageMock.setItem.mockImplementationOnce(() => { throw new Error('Full') })
      saveContinueWatching({ ...movie, id: '2' })
      expect(getContinueWatching()).toEqual([movie])
      expect(window.dispatchEvent).not.toHaveBeenCalled()
    })

    it('returns empty array when no items exist', () => {
      expect(getContinueWatching()).toEqual([])
    })

    it('saves and retrieves continue watching item', () => {
      const item = {
        id: 'tv-123',
        tmdbId: 123,
        media_type: 'tv' as const,
        title: 'Test Show',
        season: 1,
        episode: 3,
        progress: 50,
        watchedAt: Date.now(),
      }

      saveContinueWatching(item)
      const items = getContinueWatching()

      expect(items).toHaveLength(1)
      expect(items[0]?.title).toBe('Test Show')
      expect(items[0]?.episode).toBe(3)
    })

    it('updates watchedAt when saving same item again', async () => {
      const baseTime = Date.now() - 100000
      const item = {
        id: 'movie-456',
        tmdbId: 456,
        media_type: 'movie' as const,
        title: 'Test Movie',
        progress: 0,
        watchedAt: baseTime,
      }

      saveContinueWatching(item)
      const before = getContinueWatching()[0]?.watchedAt

      // Small delay to ensure different timestamp
      await new Promise(r => setTimeout(r, 10))

      saveContinueWatching({ ...item, progress: 30 })
      const after = getContinueWatching()[0]?.watchedAt

      expect(after).toBeGreaterThan(before!)
    })

    it('returns items sorted by watchedAt (most recent first)', async () => {
      const oldTime = Date.now() - 50000
      const newTime = Date.now()

      saveContinueWatching({
        id: 'a', tmdbId: 1, media_type: 'movie' as const,
        title: 'Old', progress: 0, watchedAt: oldTime,
      })

      // Ensure different timestamp
      await new Promise(r => setTimeout(r, 5))

      saveContinueWatching({
        id: 'b', tmdbId: 2, media_type: 'movie' as const,
        title: 'New', progress: 0, watchedAt: newTime,
      })

      const items = getContinueWatching()
      expect(items[0]?.title).toBe('New')
      expect(items[1]?.title).toBe('Old')
    })

    it('removes item from continue watching', () => {
      saveContinueWatching({
        id: 'tv-99', tmdbId: 99, media_type: 'tv' as const,
        title: 'Remove Me', season: 1, episode: 1, progress: 25, watchedAt: Date.now(),
      })

      expect(removeFromContinueWatching('tv-99')).toBe(true)
      expect(getContinueWatching()).toHaveLength(0)
    })

    it('returns false when removing non-existent item', () => {
      expect(removeFromContinueWatching('nonexistent')).toBe(false)
    })
  })

  describe('Source Management', () => {
    it('returns default source initially', () => {
      expect(getActiveSource()).toBe('cinezo')
      expect(getActiveSource(true)).toBe('cinezo')
    })

    it('persists the most recently selected source', () => {
      setActiveSource('vidsrc')
      setActiveSource('vidnest')
      expect(localStorageStore[LS_SOURCE_KEY]).toBe('vidnest')
      expect(getActiveSource()).toBe('vidnest')
      expect(getActiveSource(true)).toBe('vidnest')
    })

    it('restores the saved source and keeps it when anime needs a fallback', () => {
      localStorageStore[LS_SOURCE_KEY] = 'vidsrc'
      expect(getActiveSource()).toBe('vidsrc')
      expect(getActiveSource(true)).toBe('cinezo')
      expect(localStorageStore[LS_SOURCE_KEY]).toBe('vidsrc')
      expect(getActiveSource()).toBe('vidsrc')
    })

    it('uses the default when a saved source is no longer registered', () => {
      localStorageStore[LS_SOURCE_KEY] = 'constructor'
      expect(getActiveSource()).toBe('cinezo')
    })

    it('remembers the selection in the current session if storage cannot be written', () => {
      localStorageStore[LS_SOURCE_KEY] = 'vidsrc'
      localStorageMock.setItem.mockImplementationOnce(() => { throw new Error('Storage unavailable') })

      try {
        setActiveSource('vidnest')
        expect(getActiveSource()).toBe('vidnest')
      } finally {
        setActiveSource('vidsrc')
      }
    })
  })
})

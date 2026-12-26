import { describe, expect, it, vi } from 'vitest'
import { initRouter, parseRoute, routeForView, showView } from './router.js'
import { state } from './state.js'
import type { ViewName, ViewRefs } from './types.js'

describe('hash routing', () => {
  it('distinguishes a movie player, anime lists, episodes and specials', () => {
    expect(parseRoute('#/movie/9/play')).toEqual({ kind: 'detail', type: 'movie', id: 9, play: true })
    expect(parseRoute('#/anime/9/episodes')).toEqual({ kind: 'anime', id: 9, episodes: true })
    expect(parseRoute('#/anime/9/episode/72')).toEqual({ kind: 'anime', id: 9, episode: 72 })
    expect(parseRoute('#/tv/6/season/0/episode/7')).toEqual({ kind: 'detail', type: 'tv', id: 6, season: 0, episode: 7 })
    expect(parseRoute('#/tv/6/season/1/episode/0')).toEqual({ kind: 'invalid' })
    expect(parseRoute('#/search/What%3F?format=tv&year=2020')).toEqual({ kind: 'search', query: 'What?' })
  })

  it('uses the actual episode number in player links', () => {
    const anime = { ...state, currentAnimeId: 9, currentAnimeEpIndex: 0, currentAnimeEpisodes: [{ number: 72, name: 'Title' }] }
    expect(routeForView('player', anime)).toBe('#/anime/9/episode/72')
    expect(routeForView('episodes', anime)).toBe('#/anime/9/episodes')
  })

  it('accepts complete known routes and rejects suffixes', () => {
    expect(parseRoute('#/tv/42/season/2')).toEqual({ kind: 'detail', type: 'tv', id: 42, season: 2 })
    expect(parseRoute('#/anime/10')).toEqual({ kind: 'anime', id: 10 })
    expect(parseRoute('#/category/trending-anime')).toEqual({ kind: 'category', id: 'trending-anime' })
    expect(parseRoute('#/category/unknown')).toEqual({ kind: 'invalid' })
    expect(parseRoute('#/movie/42/extra')).toEqual({ kind: 'invalid' })
    expect(parseRoute('#/movie/42/season/2')).toEqual({ kind: 'invalid' })
  })

  it('generates a shareable route for a selected season', () => {
    state.currentSerieType = 'tv'
    state.currentSerieId = 42
    state.currentSeason = 2
    state.currentAnimeId = null
    expect(routeForView('episodes', state)).toBe('#/tv/42/season/2')
    expect(routeForView('detail', state)).toBe('#/tv/42')
  })

  it('generates a stable category route independently of row order', () => {
    state.currentCategoryId = 'sci-fi-fantasy'
    expect(routeForView('category', state)).toBe('#/category/sci-fi-fantasy')
  })

  it('signals readiness only after a view transition updates the DOM', async () => {
    const views = Object.fromEntries(
      (['home', 'category', 'detail', 'episodes', 'player', 'favs'] as ViewName[])
        .map(name => [name, document.createElement('section')])
    ) as ViewRefs
    initRouter(views)
    views.home.classList.add('active')
    let complete!: () => void
    const updateCallbackDone = new Promise<void>(resolve => { complete = resolve })
    const previous = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (update: () => void) => {
        update()
        return { updateCallbackDone }
      },
    })
    window.scrollTo = vi.fn()

    try {
      const ready = showView('category')
      expect(views.category.classList.contains('active')).toBe(true)
      let finished = false
      void ready.then(() => { finished = true })
      await Promise.resolve()
      expect(finished).toBe(false)
      complete()
      await ready
      expect(finished).toBe(true)
    } finally {
      if (previous) Object.defineProperty(document, 'startViewTransition', previous)
      else Reflect.deleteProperty(document, 'startViewTransition')
    }
  })

  it('accepts shared searches and rejects malformed or empty queries', () => {
    expect(parseRoute('#/search/Blade%20Runner')).toEqual({ kind: 'search', query: 'Blade Runner' })
    expect(parseRoute('#/search/%')).toEqual({ kind: 'invalid' })
    expect(parseRoute('#/search/%20')).toEqual({ kind: 'invalid' })
  })

  it('does not animate a change when reduced motion is enabled', async () => {
    const views = { home: document.createElement('section'), detail: document.createElement('section') } as ViewRefs
    initRouter(views)
    const motion = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const transition = vi.fn()
    const previous = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: transition })
    try {
      await showView('detail')
      expect(transition).not.toHaveBeenCalled()
      expect(views.detail.classList.contains('active')).toBe(true)
    } finally {
      motion.mockRestore()
      if (previous) Object.defineProperty(document, 'startViewTransition', previous)
      else Reflect.deleteProperty(document, 'startViewTransition')
    }
  })

  it('ignores late transition callbacks after rapid navigation', async () => {
    const views = { home: document.createElement('section'), detail: document.createElement('section') } as ViewRefs
    initRouter(views)
    views.home.classList.add('active')
    let apply!: () => void
    const previous = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: (callback: () => void) => ({
      updateCallbackDone: new Promise<void>(resolve => { apply = () => { callback(); resolve() } }),
    }) })
    try {
      const pending = showView('detail')
      await showView('home')
      apply()
      await pending
      expect(views.home.classList.contains('active')).toBe(true)
      expect(views.detail.classList.contains('active')).toBe(false)
    } finally {
      if (previous) Object.defineProperty(document, 'startViewTransition', previous)
      else Reflect.deleteProperty(document, 'startViewTransition')
    }
  })
})

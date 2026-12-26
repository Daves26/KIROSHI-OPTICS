import type { ViewName, ViewRefs, TmdbDetailResponse, AppState } from './types.js'
import { CLASSES, SITE_NAME, IMG_BASE } from './constants.js'
import { getCategory } from './categories.js'

// View references (injected by main)
let views: ViewRefs = {} as ViewRefs

const titles: Partial<Record<ViewName, string>> = {
  home: SITE_NAME + ' — See the Unseen',
  favs: 'Watchlist — ' + SITE_NAME,
}
const jsonLd = document.getElementById('jsonLd')
const defaultSchema = jsonLd?.textContent ?? ''
let navigation = 0

export type Route =
  | { kind: 'home' | 'watchlist' | 'invalid' }
  | { kind: 'search'; query: string }
  | { kind: 'anime'; id: number; episodes?: boolean; episode?: number }
  | { kind: 'category'; id: string }
  | { kind: 'detail'; type: 'movie' | 'tv'; id: number; season?: number; episode?: number; play?: boolean }

export function parseRoute(hash: string): Route {
  if (!hash || hash === '#/') return { kind: 'home' }
  if (hash === '#/watchlist') return { kind: 'watchlist' }
  if (hash.startsWith('#/search/')) {
    try {
      const query = decodeURIComponent(hash.slice(9).split('?')[0]!).trim()
      if (query) return { kind: 'search', query }
    } catch { return { kind: 'invalid' } }
  }
  const category = /^#\/category\/([a-z0-9-]+)$/.exec(hash)
  if (category?.[1] && getCategory(category[1])) return { kind: 'category', id: category[1] }
  const anime = /^#\/anime\/([1-9]\d*)(?:\/(episodes)|\/episode\/([1-9]\d*))?$/.exec(hash)
  if (anime) return { kind: 'anime', id: Number(anime[1]), ...(anime[2] ? { episodes: true } : {}), ...(anime[3] ? { episode: Number(anime[3]) } : {}) }
  const movie = /^#\/movie\/([1-9]\d*)\/play$/.exec(hash)
  if (movie) return { kind: 'detail', type: 'movie', id: Number(movie[1]), play: true }
  const tv = /^#\/tv\/([1-9]\d*)\/season\/(0|[1-9]\d*)(?:\/episode\/([1-9]\d*))?$/.exec(hash)
  if (tv) return { kind: 'detail', type: 'tv', id: Number(tv[1]), season: Number(tv[2]), ...(tv[3] ? { episode: Number(tv[3]) } : {}) }
  const detail = /^#\/(movie|tv)\/([1-9]\d*)$/.exec(hash)
  if (detail) return { kind: 'detail', type: detail[1] as 'movie' | 'tv', id: Number(detail[2]) }
  return { kind: 'invalid' }
}

export function routeForView(view: ViewName, state: AppState): string | null {
  if (view === 'home') return '#/'
  if (view === 'category') return state.currentCategoryId ? `#/category/${state.currentCategoryId}` : null
  if (view === 'favs') return '#/watchlist'
  if (view === 'detail' || view === 'episodes' || view === 'player') {
    if (state.currentAnimeId) {
      const base = '#/anime/' + state.currentAnimeId
      const episode = state.currentAnimeEpisodes[state.currentAnimeEpIndex ?? -1]
      return base + (view === 'player' && episode ? '/episode/' + episode.number : view === 'episodes' ? '/episodes' : '')
    }
    if (!state.currentSerieId || !state.currentSerieType) return null
    const base = '#/' + state.currentSerieType + '/' + state.currentSerieId
    if (state.currentSerieType === 'movie') return base + (view === 'player' ? '/play' : '')
    if (view === 'detail' || state.currentSeason == null) return base
    const episode = state.currentEpisodes[state.currentEpIndex ?? -1]
    return base + '/season/' + state.currentSeason + (view === 'player' && episode ? '/episode/' + episode.episode_number : '')
  }
  return null
}

export function initRouter(viewRefs: ViewRefs): void {
  views = viewRefs
}

// Focus targets for each view
const FOCUS_TARGETS: Record<ViewName, string> = {
  home: '#mainContent',
  category: '#backToHomeCategory',
  detail: '#backToHome',
  episodes: '#backToSeasons',
  player: '#backToEpisodes',
  favs: '#backToHomeFavs',
}

export function showView(name: ViewName, onPlayerExit?: () => void): Promise<void> {
  const version = ++navigation
  const same = views[name]?.classList.contains(CLASSES.VIEW_ACTIVE)
  if (name !== 'player' && views.player?.classList.contains(CLASSES.VIEW_ACTIVE)) onPlayerExit?.()
  document.title = titles[name] || titles.home!
  if (name !== 'detail' && jsonLd) jsonLd.textContent = defaultSchema

  function update(): void {
    if (version !== navigation) return
    for (const [key, view] of Object.entries(views)) view.classList.toggle(CLASSES.VIEW_ACTIVE, key === name)
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (name === 'home' && document.activeElement?.id === 'searchInput') return
    document.querySelector<HTMLElement>(FOCUS_TARGETS[name])?.focus({ preventScroll: true })
  }

  if (!same && document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    try {
      const transition = document.startViewTransition(update)
      // Skipping an animation rejects ready, but its DOM update still runs.
      void transition.ready?.catch(() => {})
      return transition.updateCallbackDone.then(() => undefined)
    } catch {
      // A browser may expose the API but refuse a transition in a hidden document.
    }
  }
  update()
  return Promise.resolve()
}

export function setViewTitle(view: ViewName, title: string): void {
  document.title = titles[view] = title + ' — ' + SITE_NAME
}

export function updateJsonLd(type: 'movie' | 'tv', data: TmdbDetailResponse): void {
  if (!jsonLd) return
  const movie = type === 'movie'
  jsonLd.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': movie ? 'Movie' : 'TVSeries',
    name: (movie ? data.title : data.name ?? data.title) ?? '',
    description: data.overview ?? '',
    image: data.poster_path ? IMG_BASE + '/w500' + data.poster_path : undefined,
    datePublished: (movie ? data.release_date : data.first_air_date)?.slice(0, 4),
    genre: data.genres?.map(g => g.name).join(', '),
    numberOfSeasons: movie ? undefined : data.number_of_seasons,
    aggregateRating: data.vote_average ? {
      '@type': 'AggregateRating',
      ratingValue: data.vote_average.toFixed(1),
      bestRating: '10',
    } : undefined,
  })
}

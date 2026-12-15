// ═══════════════════════════════════════
// ROUTER — View transitions & navigation
// ═══════════════════════════════════════

import type { ViewName, ViewRefs, TmdbDetailResponse, NormalizedAnime, MediaType, AppState } from './types.js'
import { CLASSES, TITLES } from './constants.js'
import { getCategory } from './categories.js'

// View references (injected by main)
let views: ViewRefs = {} as ViewRefs

// Track last dynamic title for restoration when navigating back from player
let lastDetailTitle: string | null = null
let lastEpisodesTitle: string | null = null
let lastCategoryTitle: string | null = null

// Track last player src to restore after watchlist/other overlays
let lastPlayerSrc = ''
let lastPlayerTitle: string | null = null
let navigation = 0

export type Route =
  | { kind: 'home' | 'watchlist' | 'invalid' }
  | { kind: 'search'; query: string }
  | { kind: 'anime'; id: number }
  | { kind: 'category'; id: string }
  | { kind: 'detail'; type: 'movie' | 'tv'; id: number; season?: number }

export function parseRoute(hash: string): Route {
  if (!hash || hash === '#/') return { kind: 'home' }
  if (hash === '#/watchlist') return { kind: 'watchlist' }
  if (hash.startsWith('#/search/')) {
    try {
      const query = decodeURIComponent(hash.slice(9)).trim()
      if (query) return { kind: 'search', query }
    } catch { return { kind: 'invalid' } }
  }
  const category = /^#\/category\/([a-z0-9-]+)$/.exec(hash)
  if (category?.[1] && getCategory(category[1])) return { kind: 'category', id: category[1] }
  const anime = /^#\/anime\/([1-9]\d*)$/.exec(hash)
  if (anime) return { kind: 'anime', id: Number(anime[1]) }
  const detail = /^#\/(movie|tv)\/([1-9]\d*)(?:\/season\/([1-9]\d*))?$/.exec(hash)
  if (detail && (detail[1] === 'tv' || !detail[3])) {
    return { kind: 'detail', type: detail[1] as 'movie' | 'tv', id: Number(detail[2]), ...(detail[3] ? { season: Number(detail[3]) } : {}) }
  }
  return { kind: 'invalid' }
}

export function routeForView(view: ViewName, state: AppState): string | null {
  if (view === 'home') return '#/'
  if (view === 'category') return state.currentCategoryId ? `#/category/${state.currentCategoryId}` : null
  if (view === 'favs') return '#/watchlist'
  if (view === 'detail' || view === 'episodes' || view === 'player') {
    if (state.currentAnimeId) return `#/anime/${state.currentAnimeId}`
    if (!state.currentSerieId || !state.currentSerieType) return null
    const base = `#/${state.currentSerieType}/${state.currentSerieId}`
    return (view === 'episodes' || view === 'player' && state.currentSerieType === 'tv') && state.currentSerieType === 'tv' && state.currentSeason
      ? `${base}/season/${state.currentSeason}` : base
  }
  return null
}

export function savePlayerSrc(src: string): void {
  lastPlayerSrc = src
}

export function getLastPlayerSrc(): string {
  return lastPlayerSrc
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
  const titles = {
    home: TITLES.home, favs: TITLES.favs, category: lastCategoryTitle,
    detail: lastDetailTitle, episodes: lastEpisodesTitle, player: lastPlayerTitle,
  }
  document.title = titles[name] || TITLES.home
  if (name !== 'detail') resetJsonLd()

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

export function setDetailTitle(name: string): void {
  lastDetailTitle = TITLES.detail(name)
  document.title = lastDetailTitle
}

export function setCategoryTitle(name: string): void {
  lastCategoryTitle = `${name} — KIROSHI OPTICS`
  document.title = lastCategoryTitle
}

export function setEpisodesTitle(name: string, season: number): void {
  lastEpisodesTitle = TITLES.episodes(name, season)
  document.title = lastEpisodesTitle
}

export function setPlayerTitle(title: string): void {
  lastPlayerTitle = TITLES.player(title)
  document.title = lastPlayerTitle
}

// Default JSON-LD schema for non-detail views
const DEFAULT_JSONLD: string = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  "name": "KIROSHI OPTICS",
  "url": "https://kiroshi-optics.vercel.app",
  "description": "A sleek movie and series streaming catalog powered by TMDB.",
  "potentialAction": {
    "@type": "SearchAction",
    "target": "https://kiroshi-optics.vercel.app/#/search/{query}",
    "query-input": "required name=query"
  }
})

export function updateJsonLd(
  type: MediaType,
  data: TmdbDetailResponse | (NormalizedAnime & { genres?: Array<{ name: string }> })
): void {
  const el = document.getElementById('jsonLd')
  if (!el || !data) return

  const schema = type === 'movie' ? {
    "@context": "https://schema.org",
    "@type": "Movie",
    "name": (data as TmdbDetailResponse).title ?? '',
    "description": (data as TmdbDetailResponse).overview ?? '',
    "image": (data as TmdbDetailResponse).poster_path ? `https://image.tmdb.org/t/p/w500${(data as TmdbDetailResponse).poster_path}` : undefined,
    "datePublished": (data as TmdbDetailResponse).release_date?.slice(0, 4),
    "genre": (data as TmdbDetailResponse).genres?.map(g => g.name).join(', '),
    "aggregateRating": (data as TmdbDetailResponse).vote_average ? {
      "@type": "AggregateRating",
      "ratingValue": (data as TmdbDetailResponse).vote_average!.toFixed(1),
      "bestRating": "10"
    } : undefined,
  } : {
    "@context": "https://schema.org",
    "@type": "TVSeries",
    "name": (data as TmdbDetailResponse).name ?? (data as NormalizedAnime).title ?? '',
    "description": (data as TmdbDetailResponse).overview ?? (data as NormalizedAnime).overview ?? '',
    "image": (data as TmdbDetailResponse).poster_path ? `https://image.tmdb.org/t/p/w500${(data as TmdbDetailResponse).poster_path}` : undefined,
    "datePublished": (data as TmdbDetailResponse).first_air_date?.slice(0, 4),
    "genre": (data as TmdbDetailResponse).genres?.map((g: any) => typeof g === 'string' ? g : g.name).join(', ') ?? (data as NormalizedAnime).genres?.join(', '),
    "numberOfSeasons": (data as TmdbDetailResponse).number_of_seasons,
    "aggregateRating": (data as TmdbDetailResponse).vote_average ? {
      "@type": "AggregateRating",
      "ratingValue": (data as TmdbDetailResponse).vote_average!.toFixed(1),
      "bestRating": "10"
    } : undefined,
  }

  el.textContent = JSON.stringify(schema)
}

function resetJsonLd(): void {
  const el = document.getElementById('jsonLd')
  if (el) {
    el.textContent = DEFAULT_JSONLD
  }
}

// ═══════════════════════════════════════
// KIROSHI OPTICS — Main Entry Point
// ═══════════════════════════════════════

/// <reference types="vite/client" />

import type { ViewName, ViewRefs, DomRefs } from './types.js'
import { LS_FAVS_KEY, LS_WATCHING_KEY } from './constants.js'
import { validateToken, clearCache } from './api.js'
import { state } from './state.js'
import { initRouter, showView as displayView, savePlayerSrc, getLastPlayerSrc, parseRoute, routeForView } from './router.js'
import {
  initPlayer,
  restorePlayerFrame,
  playEpisode,
  playAnime,
  changeSource,
  prevEpisode,
  nextEpisode,
  cancelPendingPlayback,
} from './player.js'
import {
  initViewContext,
  loadHomeRows,
  initCategoryView,
  openCategory,
  suspendCategory,
  isCategoryOpening,
  getCurrentCategoryId,
  setupSearch,
  goHome,
  openDetail,
  cancelDetailRequest,
  openAnime,
  openAnimeEpisodes,
  openSeason,
  cancelSeasonResume,
  updateAllFavIcons,
  renderFavorites,
  searchFor,
  leaveSearch,
  refreshContinueWatchingRow,
  cancelSearch,
  getIsSearchTrackingActive,
} from './views/index.js'
import { showToast } from './toast.js'
import { setupGlass } from './glass.js'
import { initErrorHandlers } from './errorHandler.js'

// ═══════════════════════════════════════
// RATE LIMIT COUNTDOWN UI
// ═══════════════════════════════════════
window.addEventListener('ratelimit', ((e: Event) => {
  const detail = (e as CustomEvent).detail as { waitMs: number; retries: number; source: string }
  const seconds = Math.ceil(detail.waitMs / 1000)
  const sourceName = detail.source === 'anilist' ? 'AniList' : 'TMDB'
  showToast(
    `${sourceName} rate limited. Retrying in ${seconds}s… (attempt ${detail.retries + 1})`,
    'warning',
    Math.max(seconds * 1000 + 500, 5000) // show long enough to cover the wait
  )
}) as EventListener)

// ── Validate token on startup ─────────
if (!validateToken()) {
  document.body.innerHTML = `
    <div class="empty">
      <div>
        <h1 style="font-size:2rem;margin-bottom:16px">Configuration Error</h1>
        <p style="opacity:0.7">Missing TMDB token. Create a <code>.env</code> file with:<br>
        <code style="display:block;margin:16px 0;background:rgba(255,255,255,0.1);padding:12px;border-radius:8px">VITE_TMDB_ACCESS_TOKEN=your_token_here</code></p>
      </div>
    </div>
  `
  throw new Error('Missing TMDB token')
}

// ── DOM refs ──────────────────────────
const views: ViewRefs = {
  home: document.getElementById('homeView')!,
  category: document.getElementById('categoryView')!,
  detail: document.getElementById('detailView')!,
  episodes: document.getElementById('episodesView')!,
  player: document.getElementById('playerView')!,
  favs: document.getElementById('favsView')!,
}

const domRefs: DomRefs = {
  homeRows: document.getElementById('homeRows')!,
  categoryTitle: document.getElementById('categoryTitle')!,
  categoryGrid: document.getElementById('categoryGrid')!,
  categoryStatus: document.getElementById('categoryStatus')!,
  categoryMore: document.getElementById('categoryMore')! as HTMLButtonElement,
  categorySentinel: document.getElementById('categorySentinel')!,
  hero: document.getElementById('hero')!,
  searchInput: document.getElementById('searchInput')! as HTMLInputElement,
  clearBtn: document.getElementById('clearBtn')!,
  searchResults: document.getElementById('searchResults')!,
  resultsGrid: document.getElementById('resultsGrid')!,
  resultsTitle: document.getElementById('resultsTitle')!,
  resultsCount: document.getElementById('resultsCount')!,
  loadMore: document.getElementById('loadMore')!,
  loadMoreBtn: document.getElementById('loadMoreBtn')!,
  favsGrid: document.getElementById('favsGrid')!,
  detailContent: document.getElementById('detailContent')!,
  episodesTitle: document.getElementById('episodesTitle')!,
  episodesContent: document.getElementById('episodesContent')!,
  playerTitle: document.getElementById('playerTitle')!,
  playerFrame: document.getElementById('playerFrame')! as HTMLIFrameElement,
  prevEpBtn: document.getElementById('prevEp')! as HTMLButtonElement,
  nextEpBtn: document.getElementById('nextEp')! as HTMLButtonElement,
  serverSelect: document.getElementById('serverSelect')! as HTMLSelectElement,
  playerBackText: document.getElementById('playerBackText')!,
}

// ── Initialize router ─────────────────
initRouter(views)
history.scrollRestoration = 'manual'
let handlingRoute = false
let routeVersion = 0
let detailOrigin: ViewName = 'home'
let homePosition = 0
let listPosition = 0
let episodePosition = 0
let previousViewBeforeFavs: ViewName = 'home'

function activeView(): ViewName {
  return (Object.keys(views) as ViewName[]).find(name => views[name].classList.contains('active')) ?? 'home'
}

function showView(name: ViewName): Promise<void> {
  const current = activeView()
  const searching = name === 'home' && getIsSearchTrackingActive()
  if (!handlingRoute) routeVersion++
  if (current === 'home' && name !== 'home') homePosition = window.scrollY
  if (current === 'favs') listPosition = window.scrollY
  if (current === 'episodes' && name === 'player') episodePosition = window.scrollY
  const openingTitle = name === 'detail' && domRefs.detailContent.getAttribute('aria-busy') === 'true'
  if (openingTitle && (current === 'category' || current === 'home' || current === 'favs')) {
    detailOrigin = current
  }
  if (name !== 'detail') cancelDetailRequest()
  if (name !== 'home') leaveSearch(openingTitle)
  if (name === 'favs') renderFavorites()
  if (name !== 'episodes') cancelSeasonResume()
  if (name !== 'category' && (current === 'category' || isCategoryOpening())) suspendCategory()
  if (name !== 'player') cancelPendingPlayback()

  const ready = displayView(name, () => domRefs.playerFrame.removeAttribute('src'))
  if (searching) document.title = `Search “${state.searchQuery}” — KIROSHI OPTICS`
  const top = name === 'home' && current !== 'home' && (!searching || current === 'detail') ? homePosition
    : name === 'favs' && current === 'detail' && detailOrigin === 'favs' ? listPosition
    : name === 'episodes' && current === 'player' ? episodePosition : 0
  void ready.then(() => {
    if (activeView() !== name) return
    if (top) window.scrollTo({ top, behavior: 'instant' })
    updateNavigation(name)
  })
  if (!handlingRoute) {
    const route = searching ? `#/search/${encodeURIComponent(state.searchQuery)}` : routeForView(name, state)
    if (route && window.location.hash !== route) {
      if (searching && window.location.hash.startsWith('#/search/')) history.replaceState(null, '', route)
      else history.pushState(null, '', route)
    }
  }
  return ready
}

initViewContext(domRefs, {
  onShowView: showView,
  onOpenDetail: openDetail,
  onOpenCategory: openCategory,
  onOpenSeason: openSeason,
  onOpenAnime: openAnime,
  onOpenAnimeEpisode: playAnime,
  onOpenAnimeEpisodes: openAnimeEpisodes,
  onPlayEpisode: playEpisode,
})
initCategoryView()

declare global {
  interface Window {
    KIROSHI: {
      state: typeof state
      clearCache: typeof clearCache
      showView: typeof showView
    }
  }
}

domRefs.serverSelect.addEventListener('change', (e: Event) => changeSource((e.target as HTMLSelectElement).value))

// ── Initialize player ─────────────────
initPlayer({
  ...domRefs,
  onShowView: showView,
})

// Navigation
const byId = (id: string) => document.getElementById(id)!
const favsBtn = byId('favsBtn')
const mobileHome = byId('mobileNavHome')
const mobileSearch = byId('mobileNavSearch')
const mobileFavs = byId('mobileNavFavs')

function updateNavigation(name: ViewName): void {
  const searching = document.activeElement === domRefs.searchInput ||
    (name === 'home' && getIsSearchTrackingActive())
  const selected = searching ? mobileSearch : name === 'favs' ? mobileFavs : name === 'home' ? mobileHome : null
  for (const button of [mobileHome, mobileSearch, mobileFavs]) {
    button.classList.toggle('active', selected === button)
    if (selected === button) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  favsBtn.setAttribute('aria-pressed', String(name === 'favs'))
}

function returnHome(): void {
  homePosition = 0
  goHome()
}

byId('logoBtn').onclick = mobileHome.onclick = returnHome
mobileSearch.onclick = () => domRefs.searchInput.focus()
domRefs.searchInput.addEventListener('focus', () => updateNavigation(activeView()))
domRefs.searchInput.addEventListener('blur', () => updateNavigation(activeView()))

function changeSeason(step: number): void {
  const season = (state.currentSeason ?? 0) + step
  if (state.currentSerieId && season >= 1 && season <= (state._totalSeasons ?? 0)) {
    void openSeason(season, state._currentTitle ?? '')
  }
}
byId('nextSeasonBtn').onclick = () => changeSeason(1)
byId('prevSeasonBtn').onclick = () => changeSeason(-1)

function closeWatchlist(): void {
  const previous = previousViewBeforeFavs
  previousViewBeforeFavs = 'home'
  if (previous === 'category' && getCurrentCategoryId()) void openCategory(getCurrentCategoryId()!)
  else if (previous === 'player' && getLastPlayerSrc()) {
    void showView('player')
    restorePlayerFrame(getLastPlayerSrc())
  } else if (previous === 'detail' && domRefs.detailContent.getAttribute('aria-busy') === 'true') {
    if (state.currentAnimeId) void openAnime(state.currentAnimeId)
    else if (state.currentSerieId && state.currentSerieType) void openDetail(state.currentSerieId, state.currentSerieType)
  } else void showView(previous)
}

favsBtn.onclick = mobileFavs.onclick = () => {
  const current = activeView()
  if (current === 'favs') return closeWatchlist()
  previousViewBeforeFavs = current
  if (current === 'player') savePlayerSrc(domRefs.playerFrame.src)
  void showView('favs')
}

byId('backToHomeFavs').onclick = closeWatchlist
byId('backToHomeCategory').onclick = goHome
byId('backToHome').onclick = () => {
  if (detailOrigin === 'category' && getCurrentCategoryId()) void openCategory(getCurrentCategoryId()!)
  else if (detailOrigin === 'favs') {
    previousViewBeforeFavs = 'home'
    void showView('favs')
  } else void showView('home')
}
byId('backToSeasons').onclick = () => showView('detail')
byId('backToEpisodes').onclick = () => showView(state.currentSerieType === 'movie' ? 'detail' : 'episodes')
domRefs.prevEpBtn.onclick = prevEpisode
domRefs.nextEpBtn.onclick = nextEpisode

// Preserve explicit theme choices across visits.
const themeButton = byId('themeToggle')
function updateTheme(): void {
  const light = document.documentElement.dataset.theme === 'light'
  themeButton.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f1f1f9' : '#06050d')
}
themeButton.onclick = () => {
  const root = document.documentElement
  const theme = root.dataset.theme === 'light' ? 'dark' : 'light'
  root.dataset.theme = theme
  updateTheme()
  try { localStorage.setItem('kiroshi_theme', theme) } catch { /* Private browsing */ }
}

window.addEventListener('storage', event => {
  if (!event.key || event.key === LS_FAVS_KEY) {
    if (activeView() === 'favs') renderFavorites()
    updateAllFavIcons()
  }
  if (!event.key || event.key === LS_WATCHING_KEY) refreshContinueWatchingRow()
})

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
  if (event.key === 'Escape' && event.target === domRefs.searchInput) {
    event.preventDefault()
    if (domRefs.searchInput.value) cancelSearch()
    else domRefs.searchInput.blur()
    return
  }
  if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea')) return
  const current = activeView()
  if (event.key === 'Escape') {
    if (current === 'favs') closeWatchlist()
    else if (current === 'category') goHome()
    else if (current === 'detail') byId('backToHome').click()
    else if (current === 'episodes') void showView('detail')
    else if (current === 'player') byId('backToEpisodes').click()
    else if (getIsSearchTrackingActive()) cancelSearch()
  } else if (event.key === '/') {
    event.preventDefault()
    domRefs.searchInput.focus()
  } else if (event.key.toLowerCase() === 'g') returnHome()
  else if (current === 'player' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault()
    if (event.key === 'ArrowLeft') prevEpisode()
    else nextEpisode()
  }
})

// Hash routes may trigger a second navigation after the series request resolves.
function handleRoute(): void {
  if (location.hash === '#mainContent') return
  const route = parseRoute(location.hash)
  const version = ++routeVersion
  handlingRoute = true
  try {
    if (route.kind === 'home') goHome()
    else if (route.kind === 'search') {
      if (getIsSearchTrackingActive() && route.query === state.searchQuery) void showView('home')
      else searchFor(route.query)
    } else if (route.kind === 'watchlist') void showView('favs')
    else if (route.kind === 'category') void openCategory(route.id)
    else if (route.kind === 'anime') void openAnime(route.id)
    else if (route.kind === 'detail') {
      void openDetail(route.id, route.type).then(() => {
        if (route.season && version === routeVersion && state._currentTitle) {
          void openSeason(route.season, state._currentTitle)
        }
      })
    } else {
      history.replaceState(null, '', '#/')
      goHome()
    }
  } finally {
    handlingRoute = false
  }
}

initErrorHandlers()
updateTheme()
setupGlass()
setupSearch()
loadHomeRows()
updateNavigation(activeView())
const header = document.querySelector('.header')!
window.addEventListener('scroll', () => header.classList.toggle('scrolled', window.scrollY > 24), { passive: true })
window.addEventListener('hashchange', handleRoute)
if (location.hash) handleRoute()

if (import.meta.env.DEV) window.KIROSHI = { state, clearCache, showView }

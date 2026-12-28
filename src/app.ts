/// <reference types="vite/client" />

import type { ViewName, ViewRefs } from './types.js'
import { limitedNetwork, LS_FAVS_KEY, LS_WATCHING_KEY } from './constants.js'
import { validateToken, clearCache } from './api.js'
import { state } from './state.js'
import { captureReturnLink, resolveReturnLink, type ReturnLink } from './returnFocus.js'
import { initRouter, showView as displayView, parseRoute, routeForView } from './router.js'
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
  initViewContext, collectDom, byId,
  loadHomeRows,
  initCategoryView,
  openCategory,
  suspendCategory,
  isCategoryOpening,
  setupSearch,
  goHome,
  openDetail,
  cancelDetailRequest,
  openAnime,
  openAnimeEpisodes,
  openSeason, highlightEpisode, refreshEpisodeProgress,
  cancelSeasonResume,
  updateAllFavIcons,
  renderFavorites,
  searchFor, searchRoute, restoreFilters,
  leaveSearch, restoreSearchField,
  refreshContinueWatchingRow,
  cancelSearch,
  getIsSearchTrackingActive,
} from './views/index.js'
import { showToast } from './toast.js'
import { setupGlass } from './glass.js'
import { initErrorHandlers } from './errorHandler.js'
import { detailSkeleton } from './views/ui.js'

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

// Validate token on startup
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

// DOM refs
const views: ViewRefs = {
  home: byId('homeView'),
  category: byId('categoryView'),
  detail: byId('detailView'),
  episodes: byId('episodesView'),
  player: byId('playerView'),
  favs: byId('favsView'),
}

const domRefs = collectDom()

// Keep the native skip-link fallback, but don't replace the current catalog route.
byId('skipToContent').addEventListener('click', event => {
  event.preventDefault()
  const main = byId('mainContent')
  main.focus({ preventScroll: true })
  main.scrollIntoView({ block: 'start' })
})

// Initialize router
initRouter(views)
history.scrollRestoration = 'manual'
let handlingRoute = false
let routeVersion = 0
let detailOrigin: ViewName = 'home'
let homePosition = 0
let listPosition = 0
let episodePosition = 0
let detailPosition = 0
let originLink: ReturnLink | null = null
function followRoute(action: () => void) {
  handlingRoute = true
  try { action() } finally { handlingRoute = false }
}
let previousViewBeforeFavs: ViewName = 'home'

function activeView(): ViewName {
  return (Object.keys(views) as ViewName[]).find(name => views[name].classList.contains('active')) ?? 'home'
}

// Direct links do not need the home catalog until the user actually returns.
let homeStarted = false
function ensureHome() {
  if (homeStarted) return
  homeStarted = true
  loadHomeRows()
}

function showView(name: ViewName): Promise<void> {
  const current = activeView()
  const searching = name === 'home' && getIsSearchTrackingActive()
  if (name === 'home' && !searching) ensureHome()
  if (!handlingRoute) routeVersion++
  if (current === 'home' && name !== 'home') homePosition = window.scrollY
  if (current === 'favs') listPosition = window.scrollY
  if (current === 'episodes' && name === 'player') episodePosition = window.scrollY
  const openingTitle = name === 'detail' && domRefs.detailContent.getAttribute('aria-busy') === 'true'
  if (current === 'detail' && !openingTitle) detailPosition = window.scrollY
  if (openingTitle && (current === 'category' || current === 'home' || current === 'favs')) {
    detailOrigin = current
    originLink = captureReturnLink(views[current], routeForView('detail', state))
  }
  if (name !== 'detail') cancelDetailRequest()
  if (name !== 'home') leaveSearch(openingTitle)
  if (name === 'favs') renderFavorites()
  if (name === 'episodes' && current === 'player') refreshEpisodeProgress()
  if (name !== 'episodes') cancelSeasonResume()
  if (name !== 'category' && (current === 'category' || isCategoryOpening())) suspendCategory()
  if (name !== 'player') cancelPendingPlayback()
  else {
    const number = state.currentAnimeId ? state.currentAnimeEpisodes[state.currentAnimeEpIndex ?? -1]?.number :
      state.currentEpisodes[state.currentEpIndex ?? -1]?.episode_number
    if (number) highlightEpisode(number)
  }

  const ready = displayView(name, () => domRefs.playerFrame.removeAttribute('src'))
  if (searching) {
    restoreSearchField()
    document.title = `Search “${state.searchQuery}” — KIROSHI OPTICS`
  }
  const top = name === 'home' && current !== 'home' && (!searching || current === 'detail') ? homePosition
    : name === 'favs' && current === 'detail' && detailOrigin === 'favs' ? listPosition
    : name === 'episodes' && current === 'player' ? episodePosition : name === 'detail' && !openingTitle ? detailPosition : 0
  const version = routeVersion
  void ready.then(() => {
    if (routeVersion !== version || activeView() !== name) return
    if (top) window.scrollTo({ top, behavior: 'instant' })
    if ((name === detailOrigin && current === 'detail') || (name === 'episodes' && current === 'player')) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (routeVersion !== version || activeView() !== name) return
        const target = name === 'episodes' ? views.episodes.querySelector<HTMLElement>('[aria-current]') :
          resolveReturnLink(originLink, views[name])
        target?.focus({ preventScroll: true })
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }))
    }
    updateNavigation(name)
  })
  if (!handlingRoute) {
    const route = searching ? searchRoute() : routeForView(name, state)
    if (route && window.location.hash !== route) {
      const replace = (searching && location.hash.startsWith('#/search/')) ||
        (current === name && (name === 'player' || name === 'episodes'))
      if (replace) history.replaceState(history.state, '', route)
      else history.pushState({ from: location.hash || '#/' }, '', route)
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

domRefs.serverSelect.onchange = () => changeSource(domRefs.serverSelect.value)

// Initialize player
initPlayer({ ...domRefs, onShowView: showView })

// Navigation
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
  const numbers = state.seasonNumbers ?? []
  const season = numbers[numbers.indexOf(state.currentSeason ?? -1) + step]
  if (state.currentSerieId && season != null) {
    void openSeason(season, state._currentTitle ?? '')
  }
}
byId('nextSeasonBtn').onclick = () => changeSeason(1)
byId('prevSeasonBtn').onclick = () => changeSeason(-1)

function closeWatchlist(): void {
  const previous = previousViewBeforeFavs
  previousViewBeforeFavs = 'home'
  if (previous === 'category' && state.currentCategoryId) void openCategory(state.currentCategoryId)
  else if (previous === 'player' && state.watchlistPlayerSrc) {
    void showView('player')
    restorePlayerFrame(state.watchlistPlayerSrc)
  } else if (previous === 'detail' && domRefs.detailContent.getAttribute('aria-busy') === 'true') {
    if (state.currentAnimeId) void openAnime(state.currentAnimeId)
    else if (state.currentSerieId && state.currentSerieType) void openDetail(state.currentSerieId, state.currentSerieType)
  } else void showView(previous)
}

favsBtn.onclick = mobileFavs.onclick = () => {
  const current = activeView()
  if (current === 'favs') return byId('backToHomeFavs').click()
  previousViewBeforeFavs = current
  if (current === 'player') state.watchlistPlayerSrc = domRefs.playerFrame.src
  void showView('favs')
}

byId('backToHomeFavs').onclick = closeWatchlist
byId('backToHomeCategory').onclick = goHome
byId('backToHome').onclick = () => {
  if (detailOrigin === 'category' && state.currentCategoryId) void openCategory(state.currentCategoryId)
  else if (detailOrigin === 'favs') {
    previousViewBeforeFavs = 'home'
    void showView('favs')
  } else void showView('home')
}
byId('backToSeasons').onclick = () => showView('detail')
byId('backToEpisodes').onclick = () => showView(state.currentSerieType === 'movie' ? 'detail' : 'episodes')
domRefs.prevEpBtn.onclick = prevEpisode
domRefs.nextEpBtn.onclick = nextEpisode

for (const id of ['backToEpisodes','backToSeasons','backToHome','backToHomeFavs','backToHomeCategory']) {
  byId(id).addEventListener('click', event => {
    if (!history.state?.from) return
    if (id === 'backToHomeCategory' && history.state.from !== '#/') return
    event.stopImmediatePropagation()
    history.back()
  }, true)
}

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
  if (event.repeat && ['ArrowLeft','ArrowRight'].includes(event.key)) return
  if (event.key === 'Escape' && event.target === domRefs.searchInput) {
    event.preventDefault()
    if (domRefs.searchInput.value) cancelSearch()
    else domRefs.searchInput.blur()
    return
  }
  if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea')) return
  const current = activeView()
  if (event.key === 'Escape') {
    if (current === 'favs') byId('backToHomeFavs').click()
    else if (current === 'category') byId('backToHomeCategory').click()
    else if (current === 'detail') byId('backToHome').click()
    else if (current === 'episodes') byId('backToSeasons').click()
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
    const current = activeView()
    if ((current === 'player' || current === 'episodes' || current === 'favs') &&
        location.hash === routeForView('detail', state) && domRefs.detailContent.getAttribute('aria-busy') !== 'true') return void showView('detail')
    if ((current === 'player' || current === 'favs') && location.hash === routeForView('episodes', state) &&
        (state.currentEpisodes.length || state.currentAnimeEpisodes.length)) return void showView('episodes')
    if (current === 'favs' && previousViewBeforeFavs === 'player' && location.hash === routeForView('player', state)) return closeWatchlist()
    if (route.kind === 'home') goHome()
    else if (route.kind === 'search') {
      restoreFilters(location.hash)
      if (getIsSearchTrackingActive() && route.query === state.searchQuery) void showView('home')
      else searchFor(route.query)
    } else if (route.kind === 'watchlist') void showView('favs')
    else if (route.kind === 'category') void openCategory(route.id)
    else if (route.kind === 'anime') {
      void openAnime(route.id).then(() => {
        if ((!route.episodes && !route.episode) || version !== routeVersion || !state._currentAnimeData) return
        const title = state._currentAnimeData.title
        followRoute(() => {
          openAnimeEpisodes(title)
          if (!route.episode) return
          const index = state.currentAnimeEpisodes.findIndex(ep => ep.number === route.episode)
          if (index >= 0) playAnime(index, title)
          else showToast('Episode unavailable. Choose another episode.', 'warning')
        })
      })
    }
    else if (route.kind === 'detail') {
      void openDetail(route.id, route.type, route.play || undefined).then(() => {
        if (route.season != null && version === routeVersion && state._currentTitle) {
          followRoute(() => void openSeason(route.season!, state._currentTitle!, route.episode))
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

domRefs.detailContent.addEventListener('error', event => {
  const img = event.target
  if (img instanceof HTMLImageElement && img.matches('.movie-poster img, .season-card img, .avatar img')) {
    if (!img.closest('.avatar')) img.insertAdjacentHTML('beforebegin', '<svg aria-hidden="true"><use href="#scan"/></svg>')
    img.remove()
  }
}, true)
initErrorHandlers()
updateTheme()
setupGlass()
setupSearch()
setupClippedPagerFocus()
setupDetailPosterHold()
if (!location.hash || location.hash === '#/' || location.hash === '#mainContent') ensureHome()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    setTimeout(() => navigator.serviceWorker.register('/sw.js').catch(() => {}), limitedNetwork() ? 4000 : 0)
  }, { once: true })
}
updateNavigation(activeView())
const header = document.querySelector('.header')!
window.addEventListener('scroll', () => header.classList.toggle('scrolled', window.scrollY > 24), { passive: true })
window.addEventListener('hashchange', handleRoute)
if (location.hash) handleRoute()

function setupClippedPagerFocus(): void {
  const mobile = window.matchMedia('(max-width: 680px)')
  const sync = () => {
    for (const button of document.querySelectorAll<HTMLButtonElement>('.row-nav button')) {
      if (mobile.matches) button.tabIndex = -1
      else button.removeAttribute('tabindex')
    }
  }
  mobile.addEventListener('change', sync)
  const rows = domRefs.homeRows
  new MutationObserver(sync).observe(rows, { childList: true, subtree: true })
  sync()
}

function setupDetailPosterHold(): void {
  const content = domRefs.detailContent
  let holdTimer = 0
  const reveal = (detail: HTMLElement) => {
    window.clearTimeout(holdTimer)
    content.querySelector('.detail-skeleton')?.remove()
    detail.removeAttribute('hidden')
    content.setAttribute('aria-busy', 'false')
  }
  const holdUntilPoster = () => {
    const detail = content.querySelector<HTMLElement>('.movie-detail:not(.detail-skeleton)')
    if (!detail) return
    const poster = detail.querySelector<HTMLImageElement>('.movie-poster img')
    if (!poster || poster.complete) {
      if (content.querySelector('.detail-skeleton') && detail.hasAttribute('hidden')) reveal(detail)
      return
    }
    if (!detail.hasAttribute('hidden')) {
      if (!content.querySelector('.detail-skeleton')) content.insertAdjacentHTML('afterbegin', detailSkeleton)
      detail.hidden = true
      content.setAttribute('aria-busy', 'true')
      const finish = () => reveal(detail)
      poster.addEventListener('load', finish, { once: true })
      poster.addEventListener('error', finish, { once: true })
      holdTimer = window.setTimeout(finish, 1200)
    }
  }
  new MutationObserver(holdUntilPoster).observe(content, { childList: true, subtree: true })
}

if (import.meta.env.DEV) window.KIROSHI = { state, clearCache, showView }

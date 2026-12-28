import { CLASSES, IMG_BASE, SKELETON_COUNT_SEARCH, SEARCH_DEBOUNCE_MS, limitedNetwork } from '../constants.js'
import { tmdb } from '../api.js'
import { state } from '../state.js'
import { normalizeTitle } from './utils.js'
import { showCardSkeletons } from './ui.js'
import { dom, actions } from './context.js'
import { buildResultCard } from './components.js'
import { createSearchVirtualScroller, type VirtualScroller } from '../virtualScroller.js'
import { restorePlayerFrame } from '../player.js'
import { openCategory } from './category.js'
import type { ViewName, TmdbMedia, TmdbSearchResponse, NormalizedAnime } from '../types.js'

type SearchItem = TmdbMedia | NormalizedAnime
let searchVersion = 0
const bySource = new Map<string, SearchItem>()
let searchGroups: SearchItem[][] = []
let tmdbPage = 0
let animePage = 0
let tmdbHasMore = true
let animeHasMore = true
let searchBusy = false
let searchScroller: VirtualScroller<SearchItem> | null = null
let settledCountLabel = ''

function invalidateSearch(): void {
  searchVersion++
  failures.clear()
  searchScroller?.destroy()
  searchScroller = null
  bySource.clear()
  searchGroups = []
  tmdbPage = 0
  animePage = 0
  tmdbHasMore = true
  animeHasMore = true
  searchBusy = false
  dom.loadMore?.classList.add(CLASSES.HIDDEN)
}

// Track the view that was active before search started
let previousViewBeforeSearch: ViewName | null = null
let previousScrollPosBeforeSearch = 0
let pendingInput: number | undefined

function syncSearchField(query: string): void {
  if (dom.searchInput.value !== query) dom.searchInput.value = query
  dom.clearBtn.classList.toggle('visible', !!query)
}

export function restoreSearchField(): void {
  if (!getIsSearchTrackingActive() || !state.searchQuery) return
  syncSearchField(state.searchQuery)
}

// A new selection replaces the detail/episode state we could previously return to.
export function leaveSearch(openingTitle: boolean): void {
  window.clearTimeout(pendingInput)
  // Keep the session so Back can restore results, but don't leave the query
  // sitting in the header on detail, category, watchlist, or episodes.
  syncSearchField('')
  if (openingTitle && previousViewBeforeSearch && ['detail', 'episodes', 'player'].includes(previousViewBeforeSearch)) {
    previousViewBeforeSearch = 'home'
    previousScrollPosBeforeSearch = 0
  }
}

export function getIsSearchTrackingActive(): boolean {
  return previousViewBeforeSearch !== null
}

type Source = 'TMDB' | 'AniList'
let failures = new Set<Source>()

function rank(item: SearchItem, query: string): number {
  const title = normalizeTitle(item.title || ('name' in item && item.name) || '')
  return title === query ? 0 : title.startsWith(query) ? 1 : title.includes(query) ? 2 : 3
}

function filterInputs() {
  return [document.querySelector<HTMLSelectElement>('#format'), document.querySelector<HTMLInputElement>('#year')] as const
}

export function searchRoute(): string {
  const [format, year] = filterInputs()
  const params = new URLSearchParams()
  if (format?.value) params.set('format', format.value)
  if (year?.value) params.set('year', year.value)
  return '#/search/' + encodeURIComponent(state.searchQuery) + (params.size ? '?' + params : '')
}

export function restoreFilters(hash = ''): void {
  const params = new URLSearchParams(hash.split('?')[1])
  const [format, year] = filterInputs()
  const previous = searchRoute()
  if (format) format.value = params.get('format') || ''
  if (year) year.value = (params.get('year') || '').replace(/[^0-9]/g, '').slice(0,4)
  if (searchGroups.length && previous !== searchRoute()) renderResults(searchGroups)
}

const sourceKey = (item: SearchItem) => item.media_type + ':' + item.id

function itemPosterUrl(item: SearchItem): string {
  const path = ('poster_path' in item && item.poster_path) || ('posterUrl' in item && item.posterUrl) ||
    ('backdrop_path' in item && item.backdrop_path) || ''
  if (!path) return ''
  if (!String(path).startsWith('/')) return String(path)
  return IMG_BASE + (innerWidth < 640 || limitedNetwork() ? '/w185' : '/w342') + path
}

function waitForPosterUrls(urls: string[], timeoutMs = 450): Promise<void> {
  const unique = [...new Set(urls.filter(Boolean))]
  if (!unique.length) return Promise.resolve()
  return new Promise(resolve => {
    let left = unique.length
    const timer = window.setTimeout(resolve, timeoutMs)
    const finish = () => {
      if (--left > 0) return
      window.clearTimeout(timer)
      resolve()
    }
    for (const url of unique) {
      const img = new Image()
      let settled = false
      const settle = () => {
        if (settled) return
        settled = true
        finish()
      }
      img.onload = img.onerror = settle
      if (url.startsWith(IMG_BASE)) img.crossOrigin = 'anonymous'
      img.src = url
      if (img.complete) settle()
    }
  })
}

function filterHint(): HTMLElement | null {
  return document.querySelector('#filters span')
}

function bindFilterHint(): void {
  const hint = filterHint()
  if (!hint) return
  if (!hint.id) hint.id = 'filterHint'
  hint.setAttribute('role', 'status')
  for (const input of filterInputs()) input?.setAttribute('aria-describedby', hint.id)
}

function updateFilterFeedback(visible: number, loaded: number, filtering: boolean): void {
  const hint = filterHint()
  if (hint) hint.textContent = filtering ? visible + ' of ' + loaded + ' loaded titles' : 'Filters apply to loaded titles'
  if (filtering) dom.resultsCount.textContent = visible + ' of ' + loaded + ' loaded titles'
  else if (settledCountLabel) dom.resultsCount.textContent = settledCountLabel
}

// Keep every source route, but give a known film a single slot in the order it first appeared.
function groupResults(index?: Record<number, number>): SearchItem[][] {
  const groups = new Map<string, SearchItem[]>()
  for (const [key, item] of bySource) {
    const film = item.media_type === 'anime' ? index?.[item.id] : undefined
    const filmKey = film !== undefined ? 'movie:' + film : null
    const groupKey = filmKey && bySource.has(filmKey) ? filmKey : key
    const group = groups.get(groupKey)
    if (!group) groups.set(groupKey, [item])
    else if (item.media_type === 'movie') group.unshift(item)
    else group.push(item)
  }
  return [...groups.values()]
}

function renderResults(all: SearchItem[][]): void {
  const [format, year] = filterInputs()
  const focused = document.activeElement
  const card = focused?.closest<HTMLElement>('[data-media-type]')
  const matches = (item: SearchItem) => {
    const date = 'year' in item ? item.year : 'release_date' in item ? item.release_date : 'first_air_date' in item ? item.first_air_date : ''
    return (!format?.value || item.media_type === format.value) && (!year?.value || String(date || '').startsWith(year.value))
  }
  const items: SearchItem[] = []
  let focusedVisible: SearchItem | undefined
  for (const group of all) {
    const visible = group.find(matches)
    if (!visible) continue
    items.push(visible)
    if (card && group.some(item => String(item.id) === card.dataset.id && item.media_type === card.dataset.mediaType)) focusedVisible = visible
  }
  updateFilterFeedback(items.length, all.length, !!(format?.value || year?.value))
  if (!items.length && all.length) {
    searchScroller?.destroy()
    searchScroller = null
    showSearchMessage('No matches in loaded titles. Clear filters or load more.')
    return
  }
  searchScroller?.destroy()
  searchScroller = null
  if (items.length > 60) {
    searchScroller = createSearchVirtualScroller(dom.resultsGrid, items, buildResultCard)
  } else {
    dom.resultsGrid.replaceChildren(...items.map(item => buildResultCard(item)))
  }
  if (card && !card.isConnected && focusedVisible) {
    const replacement = Array.from(dom.resultsGrid.querySelectorAll<HTMLElement>('[data-id]')).find(el =>
      el.dataset.id === String(focusedVisible.id) && el.dataset.mediaType === focusedVisible.media_type)
    replacement?.querySelector<HTMLElement>(focused?.matches('button') ? 'button' : 'a')?.focus({ preventScroll: true })
  }
}

export function searchFor(q: string): void {
  if (!getIsSearchTrackingActive()) {
    previousViewBeforeSearch = (document.querySelector('.view.active')?.id.replace(/View$/, '') || 'home') as ViewName
    previousScrollPosBeforeSearch = window.scrollY
    if (previousViewBeforeSearch === 'player') state._playerSrcBeforeSearch = dom.playerFrame?.src || ''
  }
  if (dom.searchInput.value.trim() !== q) dom.searchInput.value = q
  dom.clearBtn.classList.add('visible')
  void doSearch(q)
}

export function setupSearch(): void {
  bindFilterHint()
  function applyFilters() {
    history.replaceState(history.state, '', searchRoute())
    if (searchGroups.length) renderResults(searchGroups)
  }
  for (const input of filterInputs()) input?.addEventListener('input', applyFilters)
  document.getElementById('resetFilters')?.addEventListener('click', () => {
    restoreFilters()
    applyFilters()
  })
  const placeholder = () => {
    dom.searchInput.placeholder = innerWidth < 540 ? 'Search titles' : 'Search movies, series and anime'
  }
  placeholder()
  window.addEventListener('resize', placeholder)
  let composing = false
  dom.searchInput.addEventListener('compositionstart', () => { composing = true; window.clearTimeout(pendingInput) })
  dom.searchInput.addEventListener('compositionend', () => {
    composing = false
    dom.searchInput.dispatchEvent(new Event('input'))
  })
  dom.searchInput.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || composing || event.isComposing) return
    event.preventDefault()
    window.clearTimeout(pendingInput)
    const query = dom.searchInput.value.trim()
    if (query && query !== state.searchQuery) searchFor(query)
  })
  dom.searchInput.addEventListener('input', () => {
    if (composing) return
    const q = dom.searchInput.value.trim()
    if (!q) {
      cancelSearch()
      return
    }
    dom.clearBtn.classList.add('visible')
    window.clearTimeout(pendingInput)
    pendingInput = window.setTimeout(() => {
      if (q === dom.searchInput.value.trim()) searchFor(q)
    }, SEARCH_DEBOUNCE_MS)
  })

  dom.clearBtn.addEventListener('click', () => cancelSearch(true))

  dom.loadMoreBtn.addEventListener('click', () => {
    if (!searchBusy && state.searchQuery === dom.searchInput.value.trim()) void doSearch(state.searchQuery, state.searchPage + 1, true)
  })
}

export function cancelSearch(refocusInput = false): void {
  const previous = previousViewBeforeSearch
  const top = previousScrollPosBeforeSearch
  const showingResults = dom.homeRows?.closest('.view')?.classList.contains('active')
  resetSearchSession()
  // Like deleting the query with the keyboard, clearing from Home lets you type again.
  // Leave other views' existing return and focus restoration alone.
  if (refocusInput && (!showingResults || !previous || previous === 'home')) {
    dom.searchInput.focus({ preventScroll: true })
  }
  if (!showingResults || !previous) return
  if (previous === 'category' && state.currentCategoryId) {
    openCategory(state.currentCategoryId)
    return
  }
  if (previous === 'detail' && dom.detailContent?.getAttribute('aria-busy') === 'true') {
    if (state.currentAnimeId) actions.onOpenAnime(state.currentAnimeId)
    else if (state.currentSerieType && state.currentSerieId) actions.onOpenDetail(state.currentSerieId, state.currentSerieType)
    return
  }
  void Promise.resolve(actions.onShowView(previous)).then(() => {
    if (!document.getElementById(`${previous}View`)?.classList.contains('active')) return
    window.scrollTo({ top, behavior: 'instant' })
    const src = state._playerSrcBeforeSearch || state.watchlistPlayerSrc
    if (previous === 'player' && src && dom.playerFrame) restorePlayerFrame(src)
  })
}

export function resetSearchSession(): void {
  window.clearTimeout(pendingInput)
  invalidateSearch()
  previousViewBeforeSearch = null
  previousScrollPosBeforeSearch = 0
  state.searchQuery = ''
  settledCountLabel = ''
  restoreFilters()
  syncSearchField('')
  dom.searchResults?.classList.add(CLASSES.HIDDEN)
  dom.homeRows?.classList.remove(CLASSES.HIDDEN)
  dom.hero?.classList.remove(CLASSES.HIDDEN)
  dom.resultsGrid.replaceChildren()
}

export async function doSearch(query: string, page: number = 1, append: boolean = false): Promise<void> {
  if (append && (searchBusy || query !== state.searchQuery)) return
  if (!append) invalidateSearch()
  const version = searchVersion
  dom.resultsGrid.setAttribute('aria-busy', 'true')
  searchBusy = true
  dom.loadMoreBtn.disabled = true
  if (!append) {
    settledCountLabel = ''
    state.searchQuery = query
    actions.onShowView('home')
    if (!dom.searchInput.value.trim()) restoreSearchField()
    dom.resultsTitle.textContent = `“${query}”`
    dom.resultsCount.textContent = 'Searching…'
    const hint = filterHint()
    if (hint) hint.textContent = 'Filters apply to loaded titles'
    dom.loadMoreBtn.textContent = 'Load more'
    dom.loadMoreBtn.removeAttribute('aria-label')
    showCardSkeletons(dom.resultsGrid, SKELETON_COUNT_SEARCH)
    dom.searchResults?.classList.remove(CLASSES.HIDDEN)
    dom.homeRows?.classList.add(CLASSES.HIDDEN)
    dom.hero?.classList.add(CLASSES.HIDDEN)
  }

  const retry = append ? failures : new Set<Source>()
  const failed = new Set<Source>()
  const batch: SearchItem[] = []
  let succeeded = false
  const wanted = (name: Source) => !retry.size || retry.has(name)
  async function collect(name: Source, load: () => Promise<SearchItem[]>) {
    try {
      const items = await load()
      if (version !== searchVersion) return
      succeeded = true
      if (!batch.length && !searchGroups.length && items.length) {
        searchGroups = items.map(item => [item])
        await paintSearchResults(searchGroups, version)
        if (version !== searchVersion) return
        if (!settledCountLabel) dom.resultsCount.textContent = 'Searching other sources…'
      }
      batch.push(...items)
    } catch { failed.add(name) }
  }
  try {
    await Promise.all([
      tmdbHasMore && wanted('TMDB') && collect('TMDB', async () => {
        const data = await tmdb<TmdbSearchResponse>('/search/multi', { query, page: tmdbPage + 1, include_adult: false })
        if (version !== searchVersion) return []
        tmdbHasMore = ++tmdbPage < data.total_pages
        return data.results.filter((r): r is TmdbMedia => r.media_type !== 'person' && !!(r.title || r.name))
      }),
      animeHasMore && wanted('AniList') && collect('AniList', async () => {
        const { searchAnime } = await import('../anilist.js')
        if (version !== searchVersion) return []
        const data = await searchAnime(query, animePage + 1)
        if (version !== searchVersion) return []
        animePage++
        animeHasMore = data.hasNextPage
        return data.results
      }),
    ])
    if (version !== searchVersion) return
    failures = failed
    if (!succeeded && failed.size) return showSearchError()
    const term = normalizeTitle(query)
    for (const item of batch.sort((a,b) => rank(a, term) - rank(b, term))) {
      const key = sourceKey(item)
      if (!bySource.has(key)) bySource.set(key, item)
    }
    let hasAnime = false, hasMovies = false
    for (const item of bySource.values()) {
      if (item.media_type === 'anime') hasAnime = true
      if (item.media_type === 'movie') hasMovies = true
      if (hasAnime && hasMovies) break
    }
    const mapping = hasAnime && hasMovies ? await import('virtual:anime-movies').catch(() => null) : null
    if (version !== searchVersion) return
    searchGroups = groupResults(mapping?.default)
    state.searchPage = page
    const count = searchGroups.length
    const incomplete = failed.size > 0 && !count
    const more = tmdbHasMore || animeHasMore
    settledCountLabel = incomplete ? 'Search incomplete' :
      `${count.toLocaleString()} ${count === 1 ? 'result' : 'results'}${more ? ' loaded' : ''}${failed.size ? ' · Missing ' + [...failed].join(', ') : ''}`
    dom.resultsCount.textContent = settledCountLabel
    await paintSearchResults(searchGroups, version)
    if (version !== searchVersion) return
    if (!count) showSearchMessage(incomplete
      ? [...failed].join(', ') + ' unavailable. Try again to check the rest.'
      : more ? 'No matches on this page. Load more to continue.' : 'No results found. Try a different title.')
    dom.loadMoreBtn.textContent = failed.size ? 'Try again' : 'Load more'
    dom.loadMoreBtn.setAttribute('aria-label', failed.size ? 'Try again · ' + [...failed].join(', ') : 'Load more')
    dom.loadMore?.classList.toggle(CLASSES.HIDDEN, !more && !failed.size)
  } catch {
    if (version === searchVersion) showSearchError()
  } finally {
    if (version === searchVersion) {
      dom.resultsGrid.setAttribute('aria-busy', 'false')
      searchBusy = false
      dom.loadMoreBtn.disabled = false
    }
  }
}

async function paintSearchResults(all: SearchItem[][], version: number): Promise<void> {
  if (dom.resultsGrid.querySelector('.skeleton-card')) {
    const preview = all.slice(0, 8).flatMap(group => group[0] ? [group[0]] : [])
    await waitForPosterUrls(preview.map(itemPosterUrl))
    if (version !== searchVersion) return
  }
  renderResults(all)
}

function showSearchError(): void {
  if (searchGroups.length) {
    dom.resultsCount.textContent = 'Could not load more results. Try again.'
  } else {
    dom.resultsCount.textContent = 'Search unavailable'
    showSearchMessage('Could not load results. Please try again.')
  }
  dom.loadMoreBtn.textContent = 'Try again'
  dom.loadMoreBtn.removeAttribute('aria-label')
  dom.loadMore?.classList.remove(CLASSES.HIDDEN)
}

function showSearchMessage(text: string): void {
  const message = document.createElement('p')
  message.className = 'empty'
  message.textContent = text
  dom.resultsGrid.replaceChildren(message)
  if (!searchGroups.length && !tmdbHasMore && !animeHasMore) {
    const explore = document.createElement('button')
    explore.className = 'glass'
    explore.textContent = 'Explore trending titles'
    explore.onclick = () => { resetSearchSession(); void openCategory('trending') }
    message.append(explore)
  }
}

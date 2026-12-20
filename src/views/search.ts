import { CLASSES, SKELETON_COUNT_SEARCH, SEARCH_DEBOUNCE_MS } from '../constants.js'
import { tmdb } from '../api.js'
import { searchAnime as searchAnimeFromAnilist } from '../anilist.js'
import { state } from '../state.js'
import { debounce, normalizeTitle } from './utils.js'
import { buildSkeletonCard } from './ui.js'
import { dom, onOpenAnime, onOpenDetail, onShowView } from './context.js'
import { buildResultCard } from './components.js'
import { createSearchVirtualScroller, type VirtualScroller } from '../virtualScroller.js'
import type { ViewName } from '../types.js'
import { getLastPlayerSrc } from '../router.js'
import { restorePlayerFrame } from '../player.js'
import { openCategory } from './category.js'
import type { TmdbMedia, TmdbSearchResponse, NormalizedAnime } from '../types.js'

type SearchItem = TmdbMedia | NormalizedAnime
let searchVersion = 0
let searchItems: SearchItem[] = []
let tmdbPage = 0
let animePage = 0
let tmdbHasMore = true
let animeHasMore = true
let searchBusy = false
let searchScroller: VirtualScroller<SearchItem> | null = null

function invalidateSearch(): void {
  searchVersion++
  searchScroller?.destroy()
  searchScroller = null
  searchItems = []
  tmdbPage = 0
  animePage = 0
  tmdbHasMore = true
  animeHasMore = true
  searchBusy = false
  dom.loadMore?.classList.add(CLASSES.HIDDEN)
}

// ═══════════════════════════════════════
// SEARCH DEDUPLICATION
// ═══════════════════════════════════════

// Track the view that was active before search started
let previousViewBeforeSearch: ViewName | null = null
let previousScrollPosBeforeSearch = 0
let pendingInput = 0

// A new selection replaces the detail/episode state we could previously return to.
export function leaveSearch(openingTitle: boolean): void {
  pendingInput++
  if (dom.searchInput && dom.searchInput.value.trim() !== state.searchQuery) {
    dom.searchInput.value = state.searchQuery
    dom.clearBtn?.classList.toggle('visible', !!state.searchQuery)
  }
  if (openingTitle && previousViewBeforeSearch && ['detail', 'episodes', 'player'].includes(previousViewBeforeSearch)) {
    previousViewBeforeSearch = 'home'
    previousScrollPosBeforeSearch = 0
  }
}

export function getIsSearchTrackingActive(): boolean {
  return previousViewBeforeSearch !== null
}

function deduplicateSearchResults(
  tmdbItems: TmdbMedia[],
  animeItems: NormalizedAnime[]
): SearchItem[] {
  const seen = new Map<string, SearchItem>()
  const seenTitles = new Set<string>()

  // 1. Process TMDB items: allow multiple IDs for the same title
  for (const item of tmdbItems) {
    const titleKey = normalizeTitle(item.title || item.name || '')
    if (!titleKey) continue

    // Key includes ID to allow different versions (remakes, etc.)
    const uniqueKey = `${item.media_type}_${item.id}`
    seen.set(uniqueKey, item)
    seenTitles.add(titleKey)
  }

  // 2. Process Anime items: deduplicate against existing titles
  for (const item of animeItems) {
    const titleKey = normalizeTitle(item.title || '')
    if (!titleKey) continue

    // If we haven't seen this title in TMDB, add it
    // We also use a unique key for anime to allow different versions if they appear alone
    if (!seenTitles.has(titleKey)) {
      const uniqueKey = `anime_${item.id}`
      seen.set(uniqueKey, item)
      seenTitles.add(titleKey)
    }
  }

  return Array.from(seen.values())
}

export function searchFor(q: string): void {
  if (!getIsSearchTrackingActive()) {
    previousViewBeforeSearch = (document.querySelector('.view.active')?.id.replace(/View$/, '') || 'home') as ViewName
    previousScrollPosBeforeSearch = window.scrollY
    if (previousViewBeforeSearch === 'player') state._playerSrcBeforeSearch = dom.playerFrame?.src || ''
  }
  dom.searchInput!.value = q
  dom.clearBtn?.classList.add('visible')
  void doSearch(q)
}

export function setupSearch(): void {
  const handleInput = debounce((q: string, id: number) => {
    if (id === pendingInput && q === dom.searchInput?.value.trim()) searchFor(q)
  }, SEARCH_DEBOUNCE_MS)

  dom.searchInput?.addEventListener('input', () => {
    const q = dom.searchInput!.value.trim()
    if (!q) {
      cancelSearch()
      return
    }
    dom.clearBtn?.classList.add('visible')
    handleInput(q, ++pendingInput)
  })

  dom.clearBtn?.addEventListener('click', () => {
    cancelSearch(true)
  })

  dom.loadMoreBtn?.addEventListener('click', () => {
    if (!searchBusy && state.searchQuery === dom.searchInput?.value.trim()) void doSearch(state.searchQuery, state.searchPage + 1, true)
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
    dom.searchInput?.focus({ preventScroll: true })
  }
  if (!showingResults || !previous) return
  if (previous === 'category' && state.currentCategoryId) {
    openCategory(state.currentCategoryId)
    return
  }
  if (previous === 'detail' && dom.detailContent?.getAttribute('aria-busy') === 'true') {
    if (state.currentAnimeId) onOpenAnime(state.currentAnimeId)
    else if (state.currentSerieType && state.currentSerieId) onOpenDetail(state.currentSerieId, state.currentSerieType)
    return
  }
  void Promise.resolve(onShowView(previous)).then(() => {
    if (!document.getElementById(`${previous}View`)?.classList.contains('active')) return
    window.scrollTo({ top, behavior: 'instant' })
    const src = state._playerSrcBeforeSearch || getLastPlayerSrc()
    if (previous === 'player' && src && dom.playerFrame) restorePlayerFrame(src)
  })
}

export function resetSearchSession(): void {
  pendingInput++
  invalidateSearch()
  previousViewBeforeSearch = null
  previousScrollPosBeforeSearch = 0
  state.searchQuery = ''
  dom.searchInput!.value = ''
  dom.clearBtn?.classList.remove('visible')
  dom.searchResults?.classList.add(CLASSES.HIDDEN)
  dom.homeRows?.classList.remove(CLASSES.HIDDEN)
  dom.hero?.classList.remove(CLASSES.HIDDEN)
  dom.resultsGrid!.replaceChildren()
}

export async function doSearch(query: string, page: number = 1, append: boolean = false): Promise<void> {
  if (append && (searchBusy || query !== state.searchQuery)) return
  if (!append) invalidateSearch()
  const version = searchVersion
  dom.resultsGrid!.setAttribute('aria-busy', 'true')
  searchBusy = true
  if (dom.loadMoreBtn) (dom.loadMoreBtn as HTMLButtonElement).disabled = true
  if (!append) {
    state.searchQuery = query
    onShowView('home')
    dom.resultsTitle!.textContent = `“${query}”`
    dom.resultsCount!.textContent = 'Searching…'
    dom.loadMoreBtn!.textContent = 'Load more'
    dom.resultsGrid!.replaceChildren()
    for (let i = 0; i < SKELETON_COUNT_SEARCH; i++) {
      dom.resultsGrid!.appendChild(buildSkeletonCard())
    }
    dom.searchResults?.classList.remove(CLASSES.HIDDEN)
    dom.homeRows?.classList.add(CLASSES.HIDDEN)
    dom.hero?.classList.add(CLASSES.HIDDEN)
  }

  try {
    const [tmdbResult, animeResult] = await Promise.allSettled([
      tmdbHasMore ? tmdb<TmdbSearchResponse>('/search/multi', { query, page: tmdbPage + 1, include_adult: false }) : Promise.resolve(null),
      animeHasMore ? searchAnimeFromAnilist(query, animePage + 1) : Promise.resolve(null),
    ])
    if (version !== searchVersion) return

    let tmdbItems: TmdbMedia[] = []
    let animeItems: NormalizedAnime[] = []

    if (tmdbResult.status === 'fulfilled' && tmdbResult.value) {
      const data = tmdbResult.value
      tmdbItems = data.results.filter((r): r is TmdbMedia => r.media_type !== 'person' && !!(r.poster_path || r.backdrop_path))
      tmdbPage++
      tmdbHasMore = tmdbPage < data.total_pages
    }

    if (animeResult.status === 'fulfilled' && animeResult.value) {
      animeItems = animeResult.value.results
      animePage++
      animeHasMore = animeResult.value.hasNextPage
    }

    const failed = tmdbResult.status === 'rejected' || animeResult.status === 'rejected'
    const succeeded = tmdbResult.status === 'fulfilled' && !!tmdbResult.value || animeResult.status === 'fulfilled' && !!animeResult.value
    if (failed && !succeeded) {
      showSearchError()
      return
    }

    searchItems = deduplicateSearchResults(
      [...searchItems.filter((i): i is TmdbMedia => i.media_type !== 'anime'), ...tmdbItems],
      [...searchItems.filter((i): i is NormalizedAnime => i.media_type === 'anime'), ...animeItems]
    )
    state.searchPage = page
    const count = searchItems.length
    const incomplete = failed && count === 0
    dom.resultsCount!.textContent = incomplete
      ? 'Search incomplete'
      : `${count.toLocaleString()} ${count === 1 ? 'result' : 'results'}${failed ? ' · Some sources are unavailable' : ''}`
    searchScroller?.destroy()
    searchScroller = null
    if (searchItems.length > 60) {
      searchScroller = createSearchVirtualScroller(dom.resultsGrid!, searchItems, buildResultCard)
    } else {
      dom.resultsGrid!.replaceChildren(...searchItems.map(item => buildResultCard(item)))
    }
    if (!count) {
      showSearchMessage(incomplete
        ? 'No results from available sources. Try again to check the rest.'
        : 'No results found. Try a different title.')
    }
    dom.loadMoreBtn!.textContent = incomplete ? 'Try again' : 'Load more'
    dom.loadMore?.classList.toggle(CLASSES.HIDDEN, !tmdbHasMore && !animeHasMore)

  } catch {
    if (version === searchVersion) showSearchError()
  } finally {
    if (version === searchVersion) {
      dom.resultsGrid!.setAttribute('aria-busy', 'false')
      searchBusy = false
      if (dom.loadMoreBtn) (dom.loadMoreBtn as HTMLButtonElement).disabled = false
    }
  }
}

function showSearchError(): void {
  if (searchItems.length) {
    dom.resultsCount!.textContent = 'Could not load more results. Try again.'
  } else {
    dom.resultsCount!.textContent = 'Search unavailable'
    showSearchMessage('Could not load results. Please try again.')
  }
  dom.loadMoreBtn!.textContent = 'Try again'
  dom.loadMore?.classList.remove(CLASSES.HIDDEN)
}

function showSearchMessage(text: string): void {
  const message = document.createElement('p')
  message.className = 'empty'
  message.textContent = text
  dom.resultsGrid!.replaceChildren(message)
}

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initViewContext } from './context.js'
import { doSearch, leaveSearch, resetSearchSession, restoreSearchField, searchFor, setupSearch } from './search.js'

const mocks = vi.hoisted(() => ({ tmdb: vi.fn(), anime: vi.fn() }))
vi.mock('../api.js', () => ({ tmdb: mocks.tmdb }))
vi.mock('../anilist.js', () => ({ searchAnime: mocks.anime }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

const result = (id: number, page: number, totalPages: number) => ({
  results: [{ id, title: `Movie ${id}`, media_type: 'movie', poster_path: '/poster.jpg' }],
  page, total_pages: totalPages, total_results: totalPages,
})

describe('search concurrency and pagination', () => {
  beforeEach(() => {
    mocks.tmdb.mockReset()
    mocks.anime.mockReset()
    document.body.innerHTML = `
      <input id="input"><button id="clear">Clear search</button>
      <section class="view active" id="homeView">
        <div id="rows"></div><div id="hero"></div>
        <div id="results"><div id="title"></div><div id="count"></div><div id="grid"></div>
          <div id="filters"><select id="format"><option value="">All</option><option value="anime">Anime</option><option value="movie">Movies</option></select><input id="year"><span></span><button id="resetFilters">Clear filters</button></div>
          <div id="more"><button id="moreBtn">Load more</button></div>
        </div>
      </section>
    `
    window.scrollTo = vi.fn()
    const el = (id: string) => document.getElementById(id)!
    initViewContext({
      searchInput: el('input') as HTMLInputElement, resultsGrid: el('grid'), searchResults: el('results'),
      clearBtn: el('clear'),
      homeRows: el('rows'), hero: el('hero'), loadMore: el('more'),
      loadMoreBtn: el('moreBtn') as HTMLButtonElement, resultsTitle: el('title'), resultsCount: el('count'),
    } as never, { onShowView: vi.fn() } as never)
    resetSearchSession()
    setupSearch()
  })

  it('shows early results, ranks exact anime matches and keeps homonyms without posters', async () => {
    const slow = deferred<{ results: unknown[]; hasNextPage: boolean }>()
    mocks.tmdb.mockResolvedValue({ results: [{id: 1, title: 'Moon light', media_type: 'movie'}], total_pages: 1 })
    mocks.anime.mockReturnValue(slow.promise)
    const loading = doSearch('moon')
    await vi.waitFor(() => expect(document.querySelector('#grid a')?.textContent).toContain('Moon light'))
    slow.resolve({ results: [999991,999992].map(id => ({id, title: 'Moon', media_type: 'anime'})), hasNextPage: false })
    await loading
    expect(Array.from(document.querySelectorAll('#grid a'), a => a.getAttribute('href'))).toEqual(['#/anime/999991', '#/anime/999992', '#/movie/1'])
  })

  it('deduplicates films with the compact movie index, keeping distinct anime', async () => {
    mocks.tmdb.mockResolvedValue(result(149, 1, 1))
    mocks.anime.mockResolvedValue({ results: [47,54].map(id => ({ id, title: 'Anime', media_type: 'anime' })), hasNextPage: false })
    await doSearch('Movie')
    expect(Array.from(document.querySelectorAll('#grid a'), link => link.getAttribute('href'))).toEqual(['#/movie/149', '#/anime/54'])
  })

  it('keeps both routes for a mapped film when filters change, without refetching', async () => {
    mocks.tmdb.mockResolvedValue({ results: [
      { id: 149, media_type: 'movie', title: 'Film', release_date: '2001-11-02' },
      { id: 149, media_type: 'tv', name: 'Film' },
    ], total_pages: 1 })
    mocks.anime.mockResolvedValue({ results: [
      { id: 47, media_type: 'anime', title: 'Film', year: '2000' },
    ], hasNextPage: false })
    await doSearch('Film')
    const links = () => Array.from(document.querySelectorAll('#grid a'), a => a.getAttribute('href'))
    const set = (id: string, value: string) => {
      const field = document.querySelector<HTMLInputElement | HTMLSelectElement>('#' + id)!
      field.value = value
      field.dispatchEvent(new Event('input'))
    }
    expect(links()).toEqual(['#/movie/149', '#/tv/149'])
    expect(document.querySelector('#count')?.textContent).toBe('2 results')
    set('format', 'anime')
    expect(links()).toEqual(['#/anime/47'])
    expect(document.querySelector('#filters span')?.textContent).toBe('1 of 2 loaded titles')
    set('format', 'movie')
    expect(links()).toEqual(['#/movie/149'])
    set('format', '')
    set('year', '2000')
    expect(links()).toEqual(['#/anime/47'])
    document.querySelector<HTMLButtonElement>('#resetFilters')!.click()
    expect(links()).toEqual(['#/movie/149', '#/tv/149'])
    expect(mocks.tmdb).toHaveBeenCalledTimes(1)
    expect(mocks.anime).toHaveBeenCalledTimes(1)
  })

  it.each(['later page', 'retry'])('does not append a second copy when TMDB finds an existing anime on a %s', async mode => {
    if (mode === 'retry') mocks.tmdb.mockRejectedValueOnce(new Error('offline'))
    else mocks.tmdb.mockResolvedValueOnce({results: [], total_pages: 2})
    mocks.tmdb.mockResolvedValueOnce(mode === 'retry' ? result(149, 1, 1) : result(149, 2, 2))
    mocks.anime.mockResolvedValue({ results: [
      { id: 47, media_type: 'anime', title: 'Exact' }, { id: 54, media_type: 'anime', title: 'Other' },
    ], hasNextPage: false })
    const input = document.querySelector<HTMLInputElement>('#input')!
    input.value = 'Exact'
    await doSearch(input.value)
    const links = () => Array.from(document.querySelectorAll('#grid a'), a => a.getAttribute('href'))
    expect(links()).toEqual(['#/anime/47', '#/anime/54'])
    document.querySelector<HTMLButtonElement>('#moreBtn')!.click()
    await vi.waitFor(() => expect(links()).toContain('#/movie/149'))
    expect(links()).toEqual(['#/movie/149', '#/anime/54'])
    expect(document.querySelector('#count')?.textContent).toBe('2 results')
  })

  it('keeps existing anime ahead of later movie pages', async () => {
    mocks.tmdb.mockResolvedValueOnce(result(1,1,2)).mockResolvedValueOnce(result(2,2,2))
    mocks.anime.mockResolvedValue({ results: [{id: 999991, title: 'Title', media_type: 'anime'}], hasNextPage: false })
    await doSearch('Title')
    await doSearch('Title',2,true)
    expect(document.querySelector('#grid a')?.getAttribute('href')).toBe('#/anime/999991')
  })

  it('defers composition and does not trim a trailing space while typing', async () => {
    mocks.tmdb.mockResolvedValue(result(1,1,1))
    mocks.anime.mockResolvedValue({ results: [], hasNextPage: false })
    const input = document.getElementById('input') as HTMLInputElement
    input.dispatchEvent(new Event('compositionstart'))
    input.value = 'film '
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new KeyboardEvent('keydown',{ key: 'Enter' }))
    expect(mocks.tmdb).not.toHaveBeenCalled()
    input.dispatchEvent(new Event('compositionend'))
    input.dispatchEvent(new KeyboardEvent('keydown',{ key: 'Enter' }))
    expect(mocks.tmdb).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('film ')
    await vi.waitFor(() => expect(document.querySelector('#grid a')).toBeTruthy())
  })

  it('ignores a slow response from an earlier query', async () => {
    const slow = deferred<ReturnType<typeof result>>()
    mocks.tmdb.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(result(2, 1, 1))
    mocks.anime.mockResolvedValue({ results: [], hasNextPage: false, total: 0 })
    const input = document.getElementById('input') as HTMLInputElement
    input.value = 'old'
    const first = doSearch('old')
    input.value = 'new'
    await doSearch('new')
    slow.resolve(result(1, 1, 1))
    await first
    expect(document.getElementById('grid')?.textContent).toContain('Movie 2')
    expect(document.getElementById('grid')?.textContent).not.toContain('Movie 1')
  })

  it('continues only the provider that has more pages', async () => {
    mocks.tmdb.mockResolvedValueOnce(result(1, 1, 1))
    mocks.anime.mockResolvedValueOnce({ results: [], hasNextPage: true, total: 2 })
      .mockResolvedValueOnce({ results: [], hasNextPage: false, total: 2 })
    const input = document.getElementById('input') as HTMLInputElement
    input.value = 'test'
    await doSearch('test')
    await doSearch('test', 2, true)
    expect(mocks.tmdb).toHaveBeenCalledTimes(1)
    expect(mocks.anime).toHaveBeenCalledTimes(2)
    expect(mocks.anime.mock.calls[1]?.[1]).toBe(2)
  })

  it('distinguishes a failed source from an empty search and retries that source', async () => {
    mocks.tmdb.mockResolvedValue({ ...result(0, 1, 1), results: [] })
    mocks.anime.mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ results: [], hasNextPage: false, total: 0 })
    const input = document.getElementById('input') as HTMLInputElement
    const more = document.getElementById('moreBtn') as HTMLButtonElement
    input.value = 'test'
    await doSearch('test')
    expect(document.getElementById('count')?.textContent).toBe('Search incomplete')
    expect(document.getElementById('grid')?.textContent).not.toContain('No results found')
    expect(more.textContent).toBe('Try again')
    more.click()
    await vi.waitFor(() => expect(document.getElementById('grid')?.textContent).toContain('No results found'))
    expect(mocks.tmdb).toHaveBeenCalledTimes(1)
    expect(mocks.anime.mock.calls[1]?.[1]).toBe(1)
    expect(document.getElementById('more')?.classList.contains('hidden')).toBe(true)
  })

  it('restores the load-more label after a retry and keeps existing cards on a later failure', async () => {
    mocks.tmdb.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(result(1, 1, 2))
      .mockRejectedValueOnce(new Error('Unavailable'))
    mocks.anime.mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ results: [], hasNextPage: false, total: 0 })
    const input = document.getElementById('input') as HTMLInputElement
    const more = document.getElementById('moreBtn') as HTMLButtonElement
    input.value = 'test'
    await doSearch('test')
    expect(more.textContent).toBe('Try again')
    more.click()
    await vi.waitFor(() => expect(more.textContent).toBe('Load more'))
    const card = document.getElementById('grid')!.firstElementChild
    expect(card?.textContent).toContain('Movie 1')
    more.click()
    await vi.waitFor(() => expect(more.textContent).toBe('Try again'))
    expect(document.getElementById('count')?.textContent).toContain('Could not load more results')
    expect(document.getElementById('grid')?.firstElementChild).toBe(card)
  })

  it('returns focus to the search field when clearing a search started on Home', async () => {
    mocks.tmdb.mockResolvedValue(result(1, 1, 1))
    mocks.anime.mockResolvedValue({ results: [], hasNextPage: false, total: 0 })
    const input = document.getElementById('input') as HTMLInputElement
    const clear = document.getElementById('clear') as HTMLButtonElement
    searchFor('test')
    await vi.waitFor(() => expect(document.getElementById('count')?.textContent).toBe('1 result'))
    clear.focus()
    clear.click()
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
    expect(document.getElementById('results')?.classList.contains('hidden')).toBe(true)
  })

  it('clears the header field when leaving search and restores it for back-to-results', async () => {
    mocks.tmdb.mockResolvedValue(result(1, 1, 1))
    mocks.anime.mockResolvedValue({ results: [], hasNextPage: false, total: 0 })
    const input = document.getElementById('input') as HTMLInputElement
    searchFor('naruto')
    await vi.waitFor(() => expect(document.getElementById('count')?.textContent).toBe('1 result'))
    expect(input.value).toBe('naruto')
    leaveSearch(true)
    expect(input.value).toBe('')
    expect(document.getElementById('clear')?.classList.contains('visible')).toBe(false)
    restoreSearchField()
    expect(input.value).toBe('naruto')
    expect(document.getElementById('results')?.classList.contains('hidden')).toBe(false)
  })

  it('keeps the default filter hint and reports the loaded subset in the results header', async () => {
    mocks.tmdb.mockResolvedValue({ results: [
      { id: 149, media_type: 'movie', title: 'Film', release_date: '2001-11-02' },
      { id: 149, media_type: 'tv', name: 'Film' },
    ], total_pages: 1 })
    mocks.anime.mockResolvedValue({ results: [], hasNextPage: false })
    await doSearch('Film')
    expect(document.querySelector('#filters span')?.textContent).toBe('Filters apply to loaded titles')
    const format = document.querySelector<HTMLSelectElement>('#format')!
    format.value = 'movie'
    format.dispatchEvent(new Event('input'))
    expect(document.querySelector('#filters span')?.textContent).toBe('1 of 2 loaded titles')
    expect(document.querySelector('#count')?.textContent).toBe('1 of 2 loaded titles')
    format.value = ''
    format.dispatchEvent(new Event('input'))
    expect(document.querySelector('#filters span')?.textContent).toBe('Filters apply to loaded titles')
    expect(document.querySelector('#count')?.textContent).toBe('2 results')
  })
})

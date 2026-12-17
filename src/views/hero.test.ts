import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initViewContext } from './context.js'
import { initHero } from './hero.js'
import { buildResultCard } from './components.js'
import { renderFavorites } from './favorites.js'
import { updateAllFavIcons } from './ui.js'
import { getFavorites } from '../state.js'

const getPage = vi.hoisted(() => vi.fn())
vi.mock('../api.js', () => ({ tmdb: getPage }))
vi.mock('../toast.js', () => ({ showToast: vi.fn() }))
const open = vi.fn()
const film = { id: 335984, title: 'Blade Runner 2049', media_type: 'movie' as const, backdrop_path: '/feature.jpg' }
const series = { id: 1396, name: 'Breaking Bad', first_air_date: '2008-01-20', backdrop_path: '/series.jpg', genre_ids: [18], vote_average: 8.9 }
let visibility: (visible: boolean) => void
const el = (id: string) => document.getElementById(id)!

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, 'random').mockReturnValue(.99)
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      visibility = visible => cb([{ isIntersecting: visible }])
    }
    observe() {}
  })
  document.body.innerHTML = `<div id="hero" aria-busy="true">
    <div class="hero-art"></div>
    <button id="heroRotate" hidden><svg data-rotation-pause></svg><svg data-rotation-play hidden></svg></button>
    <div id="heroInfo" aria-live="polite"></div>
    <div class="actions" hidden><a id="heroDetails"></a><button class="save" id="heroSave"></button></div>
    <div class="hero-nav" hidden><button id="heroPrev"></button><button id="heroNext"></button></div>
  </div><div id="favorites"></div>`
  initViewContext({ favsGrid: el('favorites') } as never, { onOpenDetail: open } as never)
  getPage.mockImplementation(async (path: string) => ({
    results: path === '/tv/top_rated' ? [series] : [film, { ...film, id: 693134, title: 'Dune' }],
    total_pages: 1,
  }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function fakeImages(decode = vi.fn().mockResolvedValue(undefined)): void {
  vi.stubGlobal('Image', function () {
    return Object.assign(document.createElement('img'), { decode })
  })
}

async function ready(): Promise<void> {
  initHero(el('hero'))
  await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.hero-nav')?.hidden).toBe(false))
}

describe('featured movies and series', () => {
  it('does not reveal actions until the backdrop can be shown', async () => {
    let reveal!: () => void
    fakeImages(vi.fn().mockReturnValue(new Promise<void>(resolve => { reveal = resolve })))
    initHero(el('hero'))
    await vi.waitFor(() => expect(reveal).toBeDefined())
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(true)
    reveal()
    await vi.waitFor(() => expect(el('hero').getAttribute('aria-busy')).toBe('false'))
    expect(el('heroInfo').textContent).toContain(film.title)
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(false)
  })

  it('skips failed images and wraps with a single selected slide', async () => {
    fakeImages(vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(undefined))
    await ready()
    expect(el('heroInfo').textContent).toContain(series.name)
    el('heroPrev').click()
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/693134')
    el('heroDetails').click()
    expect(open).toHaveBeenCalledWith(693134, 'movie')
    el('heroNext').click()
    expect(el('heroInfo').textContent).toContain(series.name)
    expect(document.querySelectorAll('img.selected')).toHaveLength(1)
  })

  it('alternates top rated lists and saves series with their own type and premiere year', async () => {
    fakeImages()
    await ready()
    expect(getPage).toHaveBeenCalledWith('/movie/top_rated', { page: 1 })
    expect(getPage).toHaveBeenCalledWith('/tv/top_rated', { page: 1 })
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/335984')
    el('heroNext').click()
    expect(el('heroInfo').querySelector('h1')?.textContent).toBe('Breaking Bad')
    expect(Array.from(el('heroInfo').querySelectorAll('.hero-facts > span'), span => span.textContent))
      .toEqual(['2008', 'Series', 'Drama', '8.9'])
    el('heroSave').click()
    expect(Object.values(getFavorites())[0]).toMatchObject({ id: 1396, media_type: 'tv', year: '2008', title: 'Breaking Bad' })
    el('heroNext').click()
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/693134')
  })

  it('starts with a series after a movie was displayed in this tab', async () => {
    sessionStorage.setItem('kiroshi_last_feature', 'movie:335984')
    fakeImages()
    await ready()
    expect(el('heroDetails').getAttribute('href')).toBe('#/tv/1396')
  })

  it('rotates only when visible and resets after manual navigation', async () => {
    fakeImages()
    await ready()
    vi.useFakeTimers()
    visibility(true)
    vi.advanceTimersByTime(8000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/tv/1396')
    vi.advanceTimersByTime(6000)
    el('heroNext').click()
    vi.advanceTimersByTime(4000)
    expect(el('heroInfo').textContent).toContain('Dune')
    visibility(false)
    vi.advanceTimersByTime(12000)
    expect(el('heroInfo').textContent).toContain('Dune')
  })

  it('keeps the title still after any hero control gains focus until explicitly restarted', async () => {
    fakeImages()
    await ready()
    vi.useFakeTimers()
    visibility(true)
    expect(el('heroRotate').getAttribute('aria-label')).toBe('Pause featured rotation')
    expect(el('heroInfo').getAttribute('aria-live')).toBe('off')
    el('heroNext').focus()
    expect(document.activeElement).toBe(el('heroNext'))
    el('heroNext').blur()
    vi.advanceTimersByTime(16000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/335984')
    expect(el('heroInfo').getAttribute('aria-live')).toBe('polite')
    expect(el('heroRotate').getAttribute('aria-label')).toBe('Start featured rotation')
    el('heroRotate').focus()
    el('heroRotate').click()
    vi.advanceTimersByTime(8000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/tv/1396')
    expect(el('heroInfo').getAttribute('aria-live')).toBe('off')
    el('heroSave').focus()
    vi.advanceTimersByTime(8000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/tv/1396')
    expect(el('heroInfo').getAttribute('aria-live')).toBe('polite')
  })

  it('pauses on hover anywhere in the hero and honors a pointer click that also moves focus', async () => {
    fakeImages()
    await ready()
    vi.useFakeTimers()
    visibility(true)
    el('hero').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    vi.advanceTimersByTime(9000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/335984')
    expect(el('heroRotate').getAttribute('aria-label')).toBe('Pause featured rotation')
    const rotate = el('heroRotate')
    rotate.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }))
    rotate.focus()
    rotate.dispatchEvent(new MouseEvent('click', { detail: 1 }))
    el('hero').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    vi.advanceTimersByTime(9000)
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/335984')
    expect(rotate.getAttribute('aria-label')).toBe('Start featured rotation')
  })

  it('respects reduced motion and still supports manual navigation', async () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn() } as unknown as MediaQueryList)
    fakeImages()
    await ready()
    vi.useFakeTimers()
    visibility(true)
    vi.advanceTimersByTime(8000)
    expect(el('heroInfo').textContent).toContain(film.title)
    expect(el('heroRotate').hidden).toBe(true)
    el('heroNext').click()
    expect(el('heroInfo').textContent).toContain(series.name)
  })

  it('can show a single series if the movie list fails', async () => {
    getPage.mockRejectedValueOnce(new Error('offline'))
    fakeImages()
    initHero(el('hero'))
    await vi.waitFor(() => expect(el('heroInfo').textContent).toContain(series.name))
    expect(document.querySelector<HTMLElement>('.hero-nav')?.hidden).toBe(true)
  })

  it('keeps the catalog available when every backdrop fails', async () => {
    fakeImages(vi.fn().mockRejectedValue(new Error('offline')))
    initHero(el('hero'))
    await vi.waitFor(() => expect(el('hero').classList.contains('unavailable')).toBe(true))
    expect(document.querySelector<HTMLElement>('.hero-nav')?.hidden).toBe(true)
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(true)
  })

  it('keeps the feature and matching cards in sync without confusing film and TV IDs', async () => {
    fakeImages()
    await ready()
    const movie = buildResultCard(film)
    const series = buildResultCard({ ...film, media_type: 'tv' })
    document.body.append(movie, series)
    el('heroSave').click()
    updateAllFavIcons()
    expect(movie.querySelector('button')?.getAttribute('aria-pressed')).toBe('true')
    expect(series.querySelector('button')?.getAttribute('aria-pressed')).toBe('false')
    el('heroNext').click()
    expect(el('heroSave').getAttribute('aria-pressed')).toBe('false')
    el('heroPrev').click()
    expect(el('heroSave').textContent).toBe('Saved')
    renderFavorites()
    el('favorites').querySelector('button')!.click()
    renderFavorites()
    updateAllFavIcons()
    expect(getFavorites()).toEqual({})
    expect(el('heroSave').textContent).toBe('Save')
    expect(el('favorites').textContent).toContain('Your watchlist is empty')
  })
})

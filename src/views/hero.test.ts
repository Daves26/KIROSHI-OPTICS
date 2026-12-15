import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initViewContext } from './context.js'
import { initHero } from './hero.js'
import { buildResultCard } from './components.js'
import { renderFavorites } from './favorites.js'
import { updateAllFavIcons } from './ui.js'
import { getFavorites } from '../state.js'

const getMovie = vi.hoisted(() => vi.fn())
vi.mock('../api.js', () => ({ tmdb: getMovie }))
vi.mock('../toast.js', () => ({ showToast: vi.fn() }))
const open = vi.fn()
const film = { id: 335984, title: 'Blade Runner 2049', media_type: 'movie' as const, backdrop_path: '/feature.jpg' }
const el = (id: string) => document.getElementById(id)!

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  document.body.innerHTML = `<div id="hero" aria-busy="true">
    <div class="hero-art"></div><div id="heroInfo"></div>
    <div class="actions" hidden><a id="heroDetails"></a><button class="save" id="heroSave"></button></div>
    <div class="hero-nav" hidden><button id="heroPrev"></button><button id="heroNext"></button></div>
  </div><div id="favorites"></div>`
  initViewContext({ favsGrid: el('favorites') } as never, { onOpenDetail: open } as never)
  getMovie.mockResolvedValueOnce(film)
    .mockResolvedValueOnce({ ...film, id: 157336, title: 'Interstellar' })
    .mockResolvedValueOnce({ ...film, id: 693134, title: 'Dune' })
})

afterEach(() => {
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

describe('featured movies', () => {
  it('does not reveal actions until the backdrop can be shown', async () => {
    let reveal!: () => void
    fakeImages(vi.fn().mockReturnValueOnce(new Promise<void>(resolve => { reveal = resolve })))
    initHero(el('hero'))
    await Promise.resolve()
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(true)
    reveal()
    await vi.waitFor(() => expect(el('hero').getAttribute('aria-busy')).toBe('false'))
    expect(el('heroInfo').textContent).toContain(film.title)
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(false)
  })

  it('skips failed images and wraps with a single selected slide', async () => {
    fakeImages(vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(undefined))
    await ready()
    expect(el('heroInfo').textContent).toContain('Interstellar')
    el('heroPrev').click()
    expect(el('heroDetails').getAttribute('href')).toBe('#/movie/693134')
    el('heroDetails').click()
    expect(open).toHaveBeenCalledWith(693134, 'movie')
    el('heroNext').click()
    expect(el('heroInfo').textContent).toContain('Interstellar')
    expect(document.querySelectorAll('img.selected')).toHaveLength(1)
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

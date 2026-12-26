import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initHero } from './hero.js'
import { initViewContext } from './context.js'

const getPage = vi.hoisted(() => vi.fn())
vi.mock('../api.js', () => ({ tmdb: getPage }))
vi.mock('../toast.js', () => ({ showToast: vi.fn() }))

const el = (id: string) => document.getElementById(id)!
const featured = () => el('heroDetails').getAttribute('href')
const movie = (id: number) => ({ id, title: `Movie ${id}`, backdrop_path: `/movie-${id}.jpg` })
const series = (id: number) => ({ id, name: `Series ${id}`, backdrop_path: `/series-${id}.jpg` })

function pending() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

function mockImages(decode: (img: HTMLImageElement) => Promise<void>) {
  const images: HTMLImageElement[] = []
  vi.stubGlobal('Image', function () {
    const image = document.createElement('img')
    images.push(image)
    return Object.assign(image, { decode: () => decode(image) })
  })
  return images
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, 'random').mockReturnValue(.99)
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn() } as unknown as MediaQueryList)
  vi.stubGlobal('IntersectionObserver', class { observe() {} })
  document.body.innerHTML = `<div id="hero" aria-busy="true">
    <div class="hero-art"></div><div id="heroInfo"></div>
    <div class="actions" hidden><a id="heroDetails"></a><button class="save" id="heroSave"></button></div>
    <div class="hero-nav" hidden><button id="heroPrev"></button><button id="heroNext"></button></div>
  </div><div id="favorites"></div>`
  initViewContext({ favsGrid: el('favorites') } as never, { onOpenDetail: vi.fn() } as never)
  getPage.mockImplementation(async (path: string) => ({
    results: path === '/tv/top_rated' ? [series(3)] : [movie(1), movie(2)],
    total_pages: 1,
  }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('progressive hero image loading', () => {
  it.each(['movie', 'tv'])('on a normal connection reveals the available %s catalog without waiting for its sibling', async fast => {
    vi.useFakeTimers()
    const late = pending()
    getPage.mockImplementation(async (path: string) => {
      const isTv = path === '/tv/top_rated'
      if (isTv !== (fast === 'tv')) await late.promise
      return { results: isTv ? [series(3)] : [movie(1)], total_pages: 1 }
    })
    const images = mockImages(() => Promise.resolve())
    initHero(el('hero'))
    await vi.advanceTimersByTimeAsync(0)
    const first = fast === 'tv' ? '#/tv/3' : '#/movie/1'
    expect(featured()).toBe(first)
    expect(images).toHaveLength(1)
    expect(el('hero').getAttribute('aria-busy')).toBe('false')
    await vi.advanceTimersByTimeAsync(5000)
    late.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(images).toHaveLength(2)
    expect(featured()).toBe(first)
    el('heroNext').click()
    expect(featured()).toBe(fast === 'tv' ? '#/movie/1' : '#/tv/3')
  })

  it('recovers when every first-catalog image times out before the other catalog responds', async () => {
    vi.useFakeTimers()
    const late = pending()
    const held = pending()
    getPage.mockImplementation(async (path: string) => {
      if (path === '/tv/top_rated') {
        await late.promise
        return { results: [series(3)], total_pages: 1 }
      }
      return { results: [movie(1), movie(2), movie(4)], total_pages: 1 }
    })
    const images = mockImages(image => image.src.endsWith('/series-3.jpg') ? Promise.resolve() : held.promise)
    initHero(el('hero'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(images).toHaveLength(2)
    late.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(featured()).toBe('#/tv/3')
    expect(images).toHaveLength(3)
    expect(el('hero').classList.contains('unavailable')).toBe(false)
    held.resolve()
  })

  it('offers actions before the second catalog and backdrop arrive on a slow connection', async () => {
    vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } })
    const backdrop = pending()
    const tv = pending()
    getPage.mockImplementation(async (path: string) => {
      if (path === '/tv/top_rated') await tv.promise
      return { results: path === '/tv/top_rated' ? [series(3)] : [movie(1), movie(2)], total_pages: 1 }
    })
    const images = mockImages(() => backdrop.promise)
    initHero(el('hero'))
    await vi.waitFor(() => expect(featured()).toBe('#/movie/1'))
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(false)
    expect(images).toHaveLength(1)
    expect(images[0]?.src).toContain('/w780/')
    backdrop.resolve()
    await vi.waitFor(() => expect(document.querySelectorAll('img.selected')).toHaveLength(1))
    tv.resolve()
    await vi.waitFor(() => expect(document.querySelectorAll('.hero-art img')).toHaveLength(2))
    expect(images).toHaveLength(2)
    el('heroNext').click()
    expect(featured()).toBe('#/tv/3')
    await vi.waitFor(() => expect(images).toHaveLength(3))
  })

  it('shows another decoded image without waiting for the first and retains manual selection if the first arrives later', async () => {
    const slow = pending()
    mockImages(image => image.src.endsWith('/movie-1.jpg') ? slow.promise : Promise.resolve())
    initHero(el('hero'))

    await vi.waitFor(() => expect(featured()).toBe('#/tv/3'))
    expect(document.querySelector<HTMLElement>('.actions')?.hidden).toBe(false)
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.hero-nav')?.hidden).toBe(false))
    el('heroNext').click()
    expect(featured()).toBe('#/movie/2')

    slow.resolve()
    await vi.waitFor(() => expect(document.querySelectorAll('.hero-art img')).toHaveLength(3))
    expect(featured()).toBe('#/movie/2')
    expect(document.querySelectorAll('img.selected')).toHaveLength(1)
    expect((document.querySelector('img.selected') as HTMLImageElement).src).toMatch(/movie-2\.jpg$/)
    el('heroNext').click()
    expect(featured()).toBe('#/movie/1')
  })

  it('keeps the usable hero and navigation when a pending image rejects', async () => {
    const slow = pending()
    mockImages(image => image.src.endsWith('/movie-1.jpg') ? slow.promise : Promise.resolve())
    initHero(el('hero'))
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.hero-nav')?.hidden).toBe(false))
    slow.reject(new Error('decode failed'))
    await Promise.resolve()
    expect(featured()).toBe('#/tv/3')
    el('heroPrev').click()
    expect(featured()).toBe('#/movie/2')
  })

  it('bounds concurrent image work and stops loading when all initial images hang', async () => {
    vi.useFakeTimers()
    const held = pending()
    const images = mockImages(() => held.promise)
    initHero(el('hero'))
    await vi.advanceTimersByTimeAsync(0)
    expect(images).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(images).toHaveLength(2)
    expect(images.every(image => !image.hasAttribute('src'))).toBe(true)
    expect(el('hero').classList.contains('unavailable')).toBe(true)
    expect(el('hero').getAttribute('aria-busy')).toBe('false')
    held.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(document.querySelectorAll('.hero-art img')).toHaveLength(0)
  })
})

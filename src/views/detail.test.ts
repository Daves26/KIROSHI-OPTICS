import { beforeEach, describe, expect, it, vi } from 'vitest'
import { tmdb } from '../api.js'
import { playEpisode, playMovie } from '../player.js'
import { state } from '../state.js'
import { initViewContext } from './context.js'
import { cancelDetailRequest, openAnime, openDetail } from './detail.js'
import { cancelSeasonResume, openAnimeEpisodes, openSeason } from './episodes.js'

vi.mock('../api.js', () => ({ tmdb: vi.fn() }))
vi.mock('../player.js', () => ({ playEpisode: vi.fn(), playMovie: vi.fn() }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

const api = vi.mocked(tmdb)
const openSeasonFromDetail = vi.fn()
const season = { episodes: [{ name: 'Pilot', episode_number: 1 }] }

beforeEach(() => {
  vi.resetAllMocks()
  cancelSeasonResume()
  document.body.innerHTML = '<div id="detail"></div><h2 id="season"></h2><div id="episodes"></div><button id="prevSeasonBtn"></button><button id="nextSeasonBtn"></button>'
  const el = (id: string) => document.getElementById(id)!
  initViewContext({
    detailContent: el('detail'),
    episodesTitle: el('season'), episodesContent: el('episodes'),
  } as never, { onShowView: vi.fn(), onOpenSeason: openSeasonFromDetail } as never)
})

describe('detail availability', () => {
  it('browses only aired anime episodes when the announced season and schedule differ', async () => {
    const id = 811
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: () => ({ data: { Media: {
        id, title: { english: 'Fixture' }, format: 'TV', status: 'RELEASING', episodes: 24,
        nextAiringEpisode: { episode: 4, airingAt: 4102444800 },
        airingSchedule: { nodes: [{ episode: 1, airingAt: 1600000000 }] },
      } } }),
    }))
    try {
      document.body.insertAdjacentHTML('beforeend', '<p id="episodeHint"></p>')
      initViewContext({
        detailContent: document.getElementById('detail')!,
        episodesTitle: document.getElementById('season')!, episodesContent: document.getElementById('episodes')!,
      } as never, { onShowView: vi.fn(), onOpenAnimeEpisodes: openAnimeEpisodes } as never)
      await openAnime(id)
      expect(document.querySelector('.hero-facts')?.textContent).toContain('3 of 24 aired')
      document.getElementById('watchAnimeBtn')!.click()
      expect([...document.querySelectorAll<HTMLElement>('[data-episode]')].map(el => el.dataset.episode)).toEqual(['1', '2', '3'])
      expect(document.getElementById('episodeHint')?.textContent).toContain('Episode 4')
    } finally {
      vi.unstubAllGlobals()
      localStorage.clear()
    }
  })

  it('allows playback while credits are pending and recommendations have failed', async () => {
    const credits = deferred<{ cast: { name: string }[] }>()
    api.mockResolvedValueOnce({ id: 1, title: 'Movie' })
      .mockReturnValueOnce(credits.promise).mockRejectedValueOnce(new Error('Unavailable'))
    await openDetail(1, 'movie')
    const button = document.getElementById('watchMovieBtn')!
    button.click()
    expect(playMovie).toHaveBeenCalledWith(1, 'Movie')
    credits.resolve({ cast: [{ name: 'Actor' }] })
    await vi.waitFor(() => expect(document.querySelector('.cast-name')?.textContent).toBe('Actor'))
    expect(document.getElementById('watchMovieBtn')).toBe(button)
  })

  it('keeps series seasons and recommendations available when credits fail', async () => {
    api.mockResolvedValueOnce({ id: 2, name: 'Series', seasons: [{ season_number: 1, episode_count: 1 }] })
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ results: [{ id: 3, name: 'Similar', poster_path: '/poster' }] })
    await openDetail(2, 'tv')
    document.getElementById('watchSeriesBtn')!.click()
    expect(openSeasonFromDetail).toHaveBeenCalledWith(1, 'Series')
    expect(document.querySelector('.similar-row .result-title')?.textContent).toBe('Similar')
  })

  it('ignores late extras from a previous title', async () => {
    const credits = deferred<{ cast: { name: string }[] }>()
    api.mockResolvedValueOnce({ id: 1, title: 'First' }).mockReturnValueOnce(credits.promise)
      .mockResolvedValueOnce({ results: [] }).mockResolvedValueOnce({ id: 2, title: 'Second' })
      .mockResolvedValueOnce({ cast: [] }).mockResolvedValueOnce({ results: [] })
    await openDetail(1, 'movie')
    await openDetail(2, 'movie')
    credits.resolve({ cast: [{ name: 'First cast' }] })
    await credits.promise
    expect(document.querySelector('.cast-section')).toBeNull()
    expect(document.querySelector('.movie-title')?.textContent).toBe('Second')
  })
})

describe('continue watching a series', () => {
  it('does not carry an interrupted resume into the next series', async () => {
    const first = deferred<{ id: number }>()
    api.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ id: 2, name: 'Second' })
      .mockResolvedValueOnce({ cast: [] }).mockResolvedValueOnce({ results: [] })
    const opening = openDetail(1, 'tv', { title: 'First', season: 1, episode: 1 })
    cancelDetailRequest()
    await openDetail(2, 'tv')
    first.resolve({ id: 1 })
    await opening
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    expect(openSeasonFromDetail).not.toHaveBeenCalled()
  })

  it('cancels autoplay when leaving while a season is loading', async () => {
    state.currentSerieId = 1
    const pending = deferred<typeof season>()
    api.mockReturnValueOnce(pending.promise)
    const opening = openSeason(1, 'Series', 1)
    cancelSeasonResume()
    pending.resolve(season)
    await opening
    expect(playEpisode).not.toHaveBeenCalled()
    expect(document.querySelector('.ep-name')?.textContent).toBe('Pilot')
  })

  it('retains the requested episode through a retry', async () => {
    state.currentSerieId = 17
    api.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(season)
    await openSeason(2,'Series',1)
    document.querySelector<HTMLButtonElement>('#episodes button')!.click()
    await vi.waitFor(() => expect(playEpisode).toHaveBeenCalledWith(0,'Series'))
  })

  it('omits future episodes and explains an unavailable resume', async () => {
    state.currentSerieId = 17
    api.mockResolvedValueOnce({ episodes: [{ episode_number: 5, air_date: '2999-01-01' }] })
    await openSeason(2,'Series',5)
    expect(document.querySelector('[data-episode]')).toBeNull()
    expect(document.querySelector('#episodes [role=status]')?.textContent).toContain('unavailable')
    expect(playEpisode).not.toHaveBeenCalled()
  })

  it('resumes the saved episode while the season is still open', async () => {
    state.currentSerieId = 1
    api.mockResolvedValueOnce(season)
    await openSeason(1, 'Series', 1)
    expect(playEpisode).toHaveBeenCalledWith(0, 'Series')
  })

  it('does not create Full description buttons when episode descriptions are hidden', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: String(query).includes('540'),
      media: String(query),
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as unknown as MediaQueryList)
    state.currentSerieId = 1
    api.mockResolvedValueOnce({ episodes: [{ name: 'Pilot', episode_number: 1, overview: 'A long description that would normally expand.' }] })
    await openSeason(1, 'Series')
    expect(document.querySelector('.ep-desc')?.textContent).toContain('long description')
    expect(document.querySelector('.expand-description')).toBeNull()
    vi.restoreAllMocks()
  })
})

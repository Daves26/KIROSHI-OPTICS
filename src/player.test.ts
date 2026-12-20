import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  initPlayer, playAnime, playMovie, playEpisode, cancelPendingPlayback, nextEpisode, changeSource, restorePlayerFrame,
} from './player.js'
import { getContinueWatching, state, removeFromContinueWatching } from './state.js'
import { buildContinueWatchingCard } from './views/components.js'
import { CINEZO_ORIGIN } from './cinezo.js'
import { SOURCES } from './constants.js'
import type { TmdbEpisode } from './types.js'

const frame = document.createElement('iframe')
const prev = document.createElement('button')
const next = document.createElement('button')
const title = document.createElement('h1')
const back = document.createElement('span')
const select = document.createElement('select')
const showView = vi.fn()
const sender = {} as Window
Object.defineProperty(frame, 'contentWindow', { value: sender })

function send(data: unknown, origin = CINEZO_ORIGIN, source = sender): void {
  window.dispatchEvent(new MessageEvent('message', { origin, source, data }))
}

function update(currentTime: number, event = 'timeupdate', extra = {}): void {
  send({ type: 'PLAYER_EVENT', data: { event, currentTime, duration: 200, ...extra } })
}

afterEach(() => {
  cancelPendingPlayback()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

beforeEach(() => {
  showView.mockReset()
  frame.removeAttribute('src')
  localStorage.clear()
  state.currentAnimeEpIndex = null
  state.currentAnimeEpisodes = []
  state.currentEpIndex = null
  state.currentEpisodes = []
  document.body.innerHTML = '<div id="episodesContent"><button></button><button></button></div>'
  document.body.insertAdjacentHTML('beforeend', `
    <section id="playerView">
      <button id="cinezoFallback" hidden></button>
      <span id="sourceStatus" hidden></span>
    </section>`)
  initPlayer({ playerFrame: frame, playerTitle: title, prevEpBtn: prev, nextEpBtn: next,
    playerBackText: back, serverSelect: select, onShowView: showView })
})

describe('player controls', () => {
  it('defaults to the themed Cinezo player and keeps explicitly selected embeds unchanged', async () => {
    playMovie(771, 'Movie')
    await Promise.resolve()
    const url = new URL(frame.src)
    expect(url.origin + url.pathname).toBe('https://player.cinezo.live/embed/movie/771')
    expect(url.searchParams.get('primarycolor')).toBe('9d91ec')
    expect(url.searchParams.get('iconcolor')).toBe('f5f5fc')
    expect(select.value).toBe('cinezo')
    changeSource('vidrift')
    expect(frame.src).toBe('https://embed.vidrift.net/embed/movie/771')
    expect(localStorage.getItem('kiroshi_source')).toBe('vidrift')
    update(100)
    expect(getContinueWatching()[0]?.progress).toBeUndefined()
    playMovie(2, 'Other')
    await Promise.resolve()
    expect(frame.src).toBe('https://embed.vidrift.net/embed/movie/2')
  })

  it('accepts progress only from the active Cinezo frame and ignores invalid positions', async () => {
    playMovie(771, 'Movie')
    await Promise.resolve()
    const msg = { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: 50, duration: 200 } }
    send(msg, CINEZO_ORIGIN + '.invalid')
    send(msg, CINEZO_ORIGIN, window)
    send('invalid json')
    send({ ...msg, type: 'other' })
    update(NaN)
    update(-1)
    update(5, 'timeupdate', { duration: 0 })
    update(5, 'timeupdate', { duration: Infinity })
    update(5, 'timeupdate', { tmdbId: 999 })
    expect(getContinueWatching()[0]?.progress).toBeUndefined()
    send(JSON.stringify(msg))
    const movie = getContinueWatching()[0]!
    expect(movie).toMatchObject({ currentTime: 50, duration: 200, progress: 25, completed: false })
    const card = buildContinueWatchingCard(movie)
    expect(card.querySelector('progress')?.value).toBe(25)
    expect(card.querySelector('a')?.getAttribute('aria-label')).toContain('25%')
    cancelPendingPlayback()
    update(80, 'pause')
    expect(getContinueWatching()[0]?.progress).toBe(25)
  })

  it('throttles ticks, flushes on exit, and resumes tracking after a temporary view', async () => {
    vi.useFakeTimers()
    playMovie(5, 'Movie')
    await Promise.resolve()
    update(40)
    update(42)
    expect(getContinueWatching()[0]?.currentTime).toBe(40)
    vi.advanceTimersByTime(5000)
    update(45)
    expect(getContinueWatching()[0]?.currentTime).toBe(45)
    update(48)
    window.dispatchEvent(new Event('pagehide'))
    expect(getContinueWatching()[0]?.currentTime).toBe(48)
    update(49)
    cancelPendingPlayback()
    expect(getContinueWatching()[0]?.currentTime).toBe(49)
    restorePlayerFrame(frame.src)
    update(90, 'seeked')
    update(91, 'pause')
    expect(getContinueWatching()[0]?.currentTime).toBe(91)
    send({ type: 'PLAYER_EVENT', data: { event: 'ended' } })
    expect(getContinueWatching()[0]).toMatchObject({ progress: 100, completed: true })
    playMovie(5, 'Movie')
    await Promise.resolve()
    update(0)
    expect(getContinueWatching()[0]?.progress).toBe(100)
    removeFromContinueWatching('5')
    update(100, 'pause')
    expect(getContinueWatching()).toHaveLength(0)
  })

  it('isolates episode positions, including ticks buffered during navigation', async () => {
    state.currentSerieId = 456
    state.currentSeason = 1
    state.currentEpisodes = [{ episode_number: 1 }, { episode_number: 2 }] as TmdbEpisode[]
    playEpisode(0, 'Series')
    await Promise.resolve()
    expect(frame.src).toContain('/embed/tv/456/1/1?')
    update(30)
    update(31)
    nextEpisode()
    await Promise.resolve()
    update(40, 'pause', { episode: 1 })
    expect(getContinueWatching()[0]?.currentTime).toBeUndefined()
    update(75)
    playEpisode(0)
    await Promise.resolve()
    expect(getContinueWatching()[0]?.currentTime).toBe(31)
    playEpisode(1)
    await Promise.resolve()
    expect(getContinueWatching()[0]?.currentTime).toBe(75)
    state.currentSeason = 2
    playEpisode(1)
    expect(getContinueWatching()[0]?.currentTime).toBeUndefined()
  })

  it('offers a fallback after silence without switching a player that may still be working', async () => {
    vi.useFakeTimers()
    playMovie(771, 'Movie')
    await Promise.resolve()
    update(0)
    vi.advanceTimersByTime(10000)
    const button = document.getElementById('cinezoFallback')!
    expect(button.hidden).toBe(false)
    expect(select.value).toBe('cinezo')
    button.click()
    expect(frame.src).toBe('https://111movies.net/movie/771')
    expect(button.hidden).toBe(true)
    expect(localStorage.getItem('kiroshi_source')).toBeNull()
  })

  it('falls back to the mapped VidRift episode while preserving Cinezo progress and preference', async () => {
    state.currentAnimeId = 131681
    state.currentAnimeEpisodes = [{ number: 4, name: 'Episode' }]
    playAnime(0, 'Anime')
    await Promise.resolve()
    expect(frame.src).toContain('/embed/anime/131681/4?')
    update(80)
    send({ type: 'PLAYER_EVENT', data: { event: 'error' } })
    await vi.waitFor(() => expect(select.value).toBe('vidrift'))
    expect(frame.src).toBe('https://embed.vidrift.net/embed/tv/1429/4/20')
    expect(getContinueWatching()[0]).toMatchObject({ id: 'anime-131681', episode: 4, progress: 40 })
    expect(localStorage.getItem('kiroshi_source')).toBeNull()
  })

  it('offers VidRift after silence and remembers a manual selection across season boundaries', async () => {
    vi.useFakeTimers()
    state.currentAnimeId = 20
    state.currentAnimeEpisodes = [{ number: 52, name: 'First' }, { number: 53, name: 'Second' }]
    playAnime(0, 'Naruto')
    await Promise.resolve()
    vi.advanceTimersByTime(10000)
    expect(document.getElementById('cinezoFallback')?.textContent).toBe('Try VidRift')
    expect(select.value).toBe('cinezo')
    changeSource('vidrift')
    await vi.waitFor(() => expect(frame.src).toContain('/embed/tv/46260/1/52'))
    expect(localStorage.getItem('kiroshi_source')).toBe('vidrift')
    nextEpisode()
    await vi.waitFor(() => expect(frame.src).toContain('/embed/tv/46260/2/53'))
    expect(getContinueWatching()[0]?.episode).toBe(53)
  })

  it('retains the AniList fallback for missing mappings', async () => {
    state.currentAnimeId = 999999999
    state.currentAnimeEpisodes = [{ number: 4, name: 'Episode' }]
    playAnime(0, 'Anime')
    await Promise.resolve()
    send({ type: 'PLAYER_EVENT', data: { event: 'error' } })
    await vi.waitFor(() => expect(select.value).toBe('videasy'))
    expect(frame.src).toBe('https://player.videasy.net/anime/999999999/4')
    expect(document.getElementById('sourceStatus')?.hidden).toBe(true)
    expect(localStorage.getItem('kiroshi_source')).toBeNull()
  })

  it('ignores late VidRift responses after a source change or timeout', async () => {
    vi.useFakeTimers()
    let resolve!: (url: string) => void
    const pending = new Promise<string>(done => { resolve = done })
    vi.spyOn(SOURCES.vidrift!, 'getAnime').mockReturnValue(pending)
    state.currentAnimeId = 23
    state.currentAnimeEpisodes = [{ number: 1, name: 'Anime' }]
    playAnime(0)
    await Promise.resolve()
    changeSource('vidrift')
    vi.advanceTimersByTime(6000)
    expect(select.value).toBe('videasy')
    changeSource('vidrift')
    changeSource('cinezo')
    resolve('https://embed.vidrift.net/embed/tv/35876/1/1')
    await Promise.resolve()
    expect(frame.src).toContain('/embed/anime/23/1?')
    expect(select.value).toBe('cinezo')
    expect(localStorage.getItem('kiroshi_source')).toBe('cinezo')
  })

  it('never overwrites the current episode when an earlier conversion finishes late', async () => {
    let resolve!: (url: string) => void
    const pending = new Promise<string>(done => { resolve = done })
    vi.spyOn(SOURCES.vidrift!, 'getAnime').mockReturnValueOnce(pending)
    state.currentAnimeId = 23
    state.currentAnimeEpisodes = [{ number: 1, name: 'First' }, { number: 2, name: 'Second' }]
    playAnime(0)
    await Promise.resolve()
    changeSource('vidrift')
    nextEpisode()
    resolve('https://embed.vidrift.net/embed/tv/35876/1/1')
    await Promise.resolve()
    expect(frame.src).toContain('/embed/anime/23/2?')
    expect(select.value).toBe('cinezo')
    expect(getContinueWatching()[0]?.episode).toBe(2)
  })

  it('never starts playback if navigation was cancelled while waiting for the view', async () => {
    let complete!: () => void
    showView.mockReturnValueOnce(new Promise<void>(resolve => { complete = resolve }))
    playMovie(1, 'Movie')
    expect(prev.hidden && next.hidden).toBe(true)
    expect(back.textContent).toBe('Details')
    cancelPendingPlayback()
    complete()
    await Promise.resolve()
    expect(frame.hasAttribute('src')).toBe(false)
  })

  it('marks the current TV episode and respects the ends of the season', () => {
    state.currentSerieId = 1396
    state.currentSeason = 1
    state.currentEpisodes = [{ episode_number: 1, name: 'Pilot' }, { episode_number: 2, name: 'Second' }] as TmdbEpisode[]
    playEpisode(0, 'Series')
    expect(prev.disabled).toBe(true)
    expect(next.disabled).toBe(false)
    nextEpisode()
    expect(title.textContent).toContain('Second')
    expect(document.querySelector('#episodesContent button:last-child')?.getAttribute('aria-current')).toBe('true')
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1)
    expect(next.disabled).toBe(true)
    expect(getContinueWatching()[0]?.episode).toBe(2)
  })

  it('uses actual anime episode numbers when unavailable episodes are omitted', () => {
    state.currentAnimeId = 10
    state.currentAnimeEpisodes = [{ number: 1, name: 'First' }, { number: 3, name: 'Third' }]
    playAnime(1, 'Anime')
    expect(title.textContent).toBe('Episode 3')
    expect(getContinueWatching()[0]?.episode).toBe(3)
    expect(next.disabled).toBe(true)
    expect(prev.disabled).toBe(false)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initPlayer, playAnime, playMovie, playEpisode, cancelPendingPlayback, nextEpisode } from './player.js'
import { getContinueWatching, state } from './state.js'
import type { TmdbEpisode } from './types.js'

const frame = document.createElement('iframe')
const prev = document.createElement('button')
const next = document.createElement('button')
const title = document.createElement('h1')
const back = document.createElement('span')
const select = document.createElement('select')
const showView = vi.fn()

beforeEach(() => {
  showView.mockReset()
  frame.removeAttribute('src')
  localStorage.clear()
  state.currentAnimeEpIndex = null
  state.currentAnimeEpisodes = []
  state.currentEpIndex = null
  state.currentEpisodes = []
  document.body.innerHTML = '<div id="episodesContent"><button></button><button></button></div>'
  initPlayer({ playerFrame: frame, playerTitle: title, prevEpBtn: prev, nextEpBtn: next,
    playerBackText: back, serverSelect: select, onShowView: showView })
})

describe('player controls', () => {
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

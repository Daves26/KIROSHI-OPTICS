// ═══════════════════════════════════════
// PLAYER — Episode & movie playback
// ═══════════════════════════════════════

import type { ShowViewCallback } from './types.js'
import { SOURCES } from './constants.js'
import { state, getActiveSource, isRegisteredSource, setActiveSource, saveContinueWatching } from './state.js'
import { showToast } from './toast.js'
import { setPlayerTitle } from './router.js'

// DOM references (injected by main)
let playerFrame: HTMLIFrameElement
let playerTitle: HTMLElement
let prevEpBtn: HTMLButtonElement
let nextEpBtn: HTMLButtonElement
let playerBackText: HTMLElement
let serverSelect: HTMLSelectElement
let onShowView: ShowViewCallback
let playbackRequest = 0

export function cancelPendingPlayback(): void {
  playbackRequest++
}

function loadFrame(url: string, episodeIndex?: number): void {
  const request = ++playbackRequest
  const anime = isWatchingAnime()
  const active = getActiveSource(anime)
  serverSelect.replaceChildren()
  for (const [key, source] of Object.entries(SOURCES)) {
    if (anime && !source.getAnime) continue
    const option = document.createElement('option')
    option.value = key
    option.textContent = source.name
    serverSelect.append(option)
  }
  serverSelect.value = active
  const movie = episodeIndex === undefined
  prevEpBtn.hidden = nextEpBtn.hidden = movie
  playerBackText.textContent = movie ? 'Details' : 'Episodes'
  document.getElementById('backToEpisodes')?.setAttribute('aria-label', movie ? 'Back to details' : 'Back to episodes')
  if (!movie) {
    const episodes = anime ? state.currentAnimeEpisodes : state.currentEpisodes
    prevEpBtn.disabled = episodeIndex === 0
    nextEpBtn.disabled = episodeIndex >= episodes.length - 1
    document.querySelector('#episodesContent [aria-current]')?.removeAttribute('aria-current')
    document.getElementById('episodesContent')?.children[episodeIndex]?.setAttribute('aria-current', 'true')
  }
  // Wait for the destination to be visible instead of racing a fixed timeout.
  void Promise.resolve(onShowView('player')).then(() => {
    if (request === playbackRequest) playerFrame.src = url
  })
}

export interface PlayerDom {
  playerFrame: HTMLIFrameElement
  playerTitle: HTMLElement
  prevEpBtn: HTMLButtonElement
  nextEpBtn: HTMLButtonElement
  playerBackText: HTMLElement
  serverSelect: HTMLSelectElement
  onShowView: ShowViewCallback
}

export function initPlayer(dom: PlayerDom): void {
  playerFrame = dom.playerFrame
  playerTitle = dom.playerTitle
  prevEpBtn = dom.prevEpBtn
  nextEpBtn = dom.nextEpBtn
  playerBackText = dom.playerBackText
  serverSelect = dom.serverSelect
  onShowView = dom.onShowView
}

// ── Play Episode ──────────────────────
export function playEpisode(idx: number, title: string | null = null): void {
  const ep = state.currentEpisodes[idx]
  if (!ep) {
    console.error('Episode not found at index', idx)
    return
  }

  const source = SOURCES[getActiveSource()]
  if (!source) {
    console.error('No video source available')
    return
  }

  state.currentEpIndex = idx
  const url = source.getTv(state.currentSerieId!, state.currentSeason!, ep.episode_number)

  if (title) {
    state._currentTitle = title
  }
  const epTitle = title ?? state._currentTitle ?? 'Unknown'
  playerTitle.textContent = `S${state.currentSeason} E${ep.episode_number} – ${ep.name}`

  loadFrame(url, idx)

  setPlayerTitle(`${epTitle} - S${state.currentSeason}E${ep.episode_number}`)

  // Save to continue watching
  saveContinueWatching({
    id: `tv-${state.currentSerieId}`,
    tmdbId: state.currentSerieId!,
    media_type: 'tv',
    title: epTitle,
    poster_path: state.currentPosterPath,
    season: state.currentSeason!,
    episode: ep.episode_number,
  })
}

// ── Play Movie ────────────────────────
export function playMovie(id: number, title: string): void {
  const source = SOURCES[getActiveSource()]
  if (!source) {
    console.error('No video source available')
    return
  }

  const url = source.getMovie(id)

  playerTitle.textContent = title
  state.currentEpisodes = []
  state.currentEpIndex = null

  loadFrame(url)
  setPlayerTitle(title)

  // Save to continue watching
  saveContinueWatching({
    id: String(id),
    tmdbId: id,
    media_type: 'movie',
    title,
    poster_path: state.currentPosterPath,
  })
}

// ── Play Anime ────────────────────────
export function playAnime(idx: number, title: string | null = null): void {
  const epNum = state.currentAnimeEpisodes[idx]?.number
  if (!epNum) return
  state.currentAnimeEpIndex = idx
  const source = SOURCES[getActiveSource(true)]
  if (!source?.getAnime) {
    console.error('No anime source available')
    return
  }

  const url = source.getAnime(state.currentAnimeId!, epNum)

  const epTitle = title ?? state._currentAnimeTitle ?? 'Unknown'
  playerTitle.textContent = `Episode ${epNum}`

  loadFrame(url, idx)
  setPlayerTitle(`${epTitle} - Episode ${epNum}`)

  // Save to continue watching
  saveContinueWatching({
    id: `anime-${state.currentAnimeId}`,
    tmdbId: state.currentAnimeId!,
    media_type: 'anime',
    title: epTitle,
    poster_path: state.currentPosterPath,
    episode: epNum,
  })
}

// ── Source switching ──────────────────

function isWatchingAnime(): boolean {
  return state.currentAnimeEpIndex !== null && state.currentAnimeEpisodes.length > 0
}

/**
 * Switch the current iframe and remember the selected source.
 */
export function changeSource(newKey: string): void {
  const source = isRegisteredSource(newKey) ? SOURCES[newKey] : undefined
  if (!source) {
    console.error(`Invalid source key: ${newKey}`)
    showToast(`Error: Source "${newKey}" not found`, 'error')
    return
  }

  let url: string | undefined
  if (isWatchingAnime()) {
    url = source.getAnime?.(state.currentAnimeId!, state.currentAnimeEpisodes[state.currentAnimeEpIndex!]?.number)
  } else if (state.currentEpIndex !== null && state.currentEpisodes.length > 0) {
    // TV Episode
    const ep = state.currentEpisodes[state.currentEpIndex]
    if (ep) {
      url = source.getTv(state.currentSerieId!, state.currentSeason!, ep.episode_number)
    }
  } else if (state.currentSerieId) {
    // Movie
    url = source.getMovie(state.currentSerieId)
  }

  if (!url) {
    serverSelect.value = getActiveSource(isWatchingAnime())
    showToast('No compatible source found', 'warning')
    return
  }

  setActiveSource(newKey)
  cancelPendingPlayback()
  playerFrame.src = url
  serverSelect.value = newKey
  showToast(`Switched to ${source.name}`, 'info')
}

// ── Navigation helpers ────────────────
export function prevEpisode(): void {
  if (state.currentEpIndex !== null && state.currentEpIndex > 0) {
    playEpisode(state.currentEpIndex - 1)
  } else if (state.currentAnimeEpIndex !== null && state.currentAnimeEpIndex > 0) {
    playAnime(state.currentAnimeEpIndex - 1)
  }
}

export function nextEpisode(): void {
  if (state.currentEpIndex !== null && state.currentEpIndex < state.currentEpisodes.length - 1) {
    playEpisode(state.currentEpIndex + 1)
  } else if (state.currentAnimeEpIndex !== null && state.currentAnimeEpIndex < state.currentAnimeEpisodes.length - 1) {
    playAnime(state.currentAnimeEpIndex + 1)
  }
}

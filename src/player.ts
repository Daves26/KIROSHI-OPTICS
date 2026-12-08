// ═══════════════════════════════════════
// PLAYER — Episode & movie playback
// ═══════════════════════════════════════

import type { ViewName, ContinueWatchingItem } from './types.js'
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
let onShowView: (name: ViewName, onPlayerExit?: () => void) => void
let loadTimer: ReturnType<typeof setTimeout> | null = null

export function cancelPendingPlayback(): void {
  if (loadTimer) clearTimeout(loadTimer)
  loadTimer = null
}

function loadFrame(url: string): void {
  cancelPendingPlayback()
  playerFrame.src = ''
  onShowView('player')
  loadTimer = setTimeout(() => {
    playerFrame.src = url
    loadTimer = null
  }, 100)
}

export interface PlayerDom {
  playerFrame: HTMLIFrameElement
  playerTitle: HTMLElement
  prevEpBtn: HTMLButtonElement
  nextEpBtn: HTMLButtonElement
  playerBackText: HTMLElement
  serverSelect: HTMLSelectElement
  onShowView: (name: ViewName, onPlayerExit?: () => void) => void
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
  state.currentEpIndex = idx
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

  const url = source.getTv(state.currentSerieId!, state.currentSeason!, ep.episode_number)

  if (title) {
    state._currentTitle = title
  }
  const epTitle = title ?? state._currentTitle ?? 'Unknown'
  playerTitle.textContent = `T${state.currentSeason} E${ep.episode_number} – ${ep.name}`

  // Clear iframe before loading new source
  loadFrame(url)

  // Show episode navigation
  prevEpBtn.style.display = ''
  nextEpBtn.style.display = ''
  prevEpBtn.disabled = idx === 0
  nextEpBtn.disabled = idx === state.currentEpisodes.length - 1

  if (playerBackText) playerBackText.textContent = 'Episodes'

  // Update page title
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
  } as ContinueWatchingItem)

  // Filter source dropdown: show all sources for TV content
  if (window._populateSourceDropdown) window._populateSourceDropdown(false)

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
  
  // Hide episode navigation for movies
  prevEpBtn.style.display = 'none'
  nextEpBtn.style.display = 'none'

  if (playerBackText) playerBackText.textContent = 'Details'

  // Update page title
  setPlayerTitle(title)

  // Save to continue watching
  saveContinueWatching({
    id: String(id),
    tmdbId: id,
    media_type: 'movie',
    title,
    poster_path: state.currentPosterPath,
  } as ContinueWatchingItem)

  // Filter source dropdown: show all sources for movies
  if (window._populateSourceDropdown) window._populateSourceDropdown(false)

  // Clear iframe before loading
  loadFrame(url)
}

// ── Play Anime ────────────────────────
export function playAnime(idx: number, title: string | null = null): void {
  state.currentAnimeEpIndex = idx
  const epNum = idx + 1 // AniList uses 1-based episode numbers
  const source = SOURCES[getActiveSource(true)]
  if (!source?.getAnime) {
    console.error('No anime source available')
    return
  }

  const url = source.getAnime(state.currentAnimeId!, epNum)

  const epTitle = title ?? state._currentAnimeTitle ?? 'Unknown'
  playerTitle.textContent = `Episode ${epNum}`

  // Clear iframe before loading
  loadFrame(url)

  // Show episode navigation
  prevEpBtn.style.display = ''
  nextEpBtn.style.display = ''
  const totalEps = state.currentAnimeEpisodes.length
  prevEpBtn.disabled = idx === 0
  nextEpBtn.disabled = idx >= totalEps - 1

  if (playerBackText) playerBackText.textContent = 'Episodes'

  setPlayerTitle(`${epTitle} - Episode ${epNum}`)

  // Save to continue watching
  saveContinueWatching({
    id: `anime-${state.currentAnimeId}`,
    tmdbId: state.currentAnimeId!,
    media_type: 'anime',
    title: epTitle,
    poster_path: state.currentPosterPath,
    episode: epNum,
  } as ContinueWatchingItem)

  // Filter source dropdown: show only anime-compatible sources
  if (window._populateSourceDropdown) window._populateSourceDropdown(true)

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
    url = source.getAnime?.(state.currentAnimeId!, state.currentAnimeEpIndex! + 1)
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
  playerFrame.src = ''
  loadTimer = setTimeout(() => {
    playerFrame.src = url
    loadTimer = null
  }, 100)

  serverSelect.value = newKey
  showToast(`Switched to ${source.name}`, 'info')
}

/**
 * Try next source - useful if current source is not working
 * Cycles through all sources, skipping incompatible ones for anime
 */
export function tryNextSource(): void {
  const animeOnly = isWatchingAnime()
  const keys = Object.keys(SOURCES).filter(key => !animeOnly || SOURCES[key]?.getAnime)
  const currentIndex = keys.indexOf(serverSelect.value || getActiveSource(animeOnly))
  const nextKey = keys[(currentIndex + 1) % keys.length]
  if (!nextKey) {
    showToast('No compatible source found', 'warning')
    return
  }
  changeSource(nextKey)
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

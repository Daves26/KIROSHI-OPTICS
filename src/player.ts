import { CINEZO_ORIGIN, watchCinezo } from './cinezo.js'
import type { ShowViewCallback, VideoSource } from './types.js'
import { SOURCES } from './constants.js'
import {
  state, historyEntry, getPlaybackPosition, getActiveSource, isRegisteredSource, setActiveSource, saveContinueWatching,
  savePlaybackPosition, type WatchingSelection,
} from './state.js'
import { showToast } from './toast.js'
import { setViewTitle } from './router.js'
import type { DomRefs } from './views/context.js'

type PlayerDom = Pick<DomRefs, 'playerFrame' | 'playerTitle' | 'prevEpBtn' | 'nextEpBtn' |
  'playerBackText' | 'serverSelect'> & { onShowView: ShowViewCallback }
let controls: PlayerDom
let playbackRequest = 0
let selection: WatchingSelection | undefined
let stopTracking: (() => void) | undefined
let lookupTimer: number | undefined
let slowTimer: number | undefined
let currentSource = ''
function message(id: string, text: string) {
  const node = document.getElementById(id)
  if (node) node.textContent = text
}

export function cancelPendingPlayback(): void {
  playbackRequest++
  window.clearTimeout(slowTimer)
  const other = document.getElementById('otherSource')
  if (other) other.hidden = true
  if (controls?.playerFrame) controls.playerFrame.onload = null
  if (lookupTimer !== undefined) {
    window.clearTimeout(lookupTimer)
    lookupTimer = undefined
    const status = document.getElementById('sourceStatus')
    if (status) status.hidden = true
  }
  stopTracking?.()
  stopTracking = undefined
  const fallback = document.getElementById('cinezoFallback')
  if (fallback) {
    fallback.hidden = true
    fallback.onclick = null
  }
}

function sourceUrl(source: VideoSource, item: WatchingSelection) {
  if (item.media_type === 'anime') {
    // The anime history key stores AniList's ID. Only the outgoing VidRift URL uses TMDB.
    const anime = state._currentAnimeData
    return source.getAnime?.(item.tmdbId, item.episode, anime?.id === item.tmdbId ? anime.format : undefined)
  }
  if (item.media_type === 'tv') return source.getTv(item.tmdbId, item.season!, item.episode!)
  return source.getMovie(item.tmdbId)
}

// Also used when returning from search or the watchlist without a new selection.
export function restorePlayerFrame(url: string): void {
  const { playerFrame, playerTitle, serverSelect } = controls
  cancelPendingPlayback()
  const item = selection
  const cinezo = url.startsWith(CINEZO_ORIGIN + '/embed/')
  document.getElementById('playerView')?.classList.toggle('cinezo-active', cinezo)
  if (cinezo && item) {
    // Recreate the browsing context so queued messages from an older episode
    // cannot pass the source check even if the payload omits episode numbers.
    if (playerFrame.src.startsWith(CINEZO_ORIGIN + '/') && playerFrame.parentNode) {
      const { parentNode, nextSibling } = playerFrame
      playerFrame.remove()
      playerFrame.removeAttribute('src')
      parentNode.insertBefore(playerFrame, nextSibling)
    }
    const fallback = document.getElementById('cinezoFallback')
    const alternate = item.media_type === 'anime' ? 'vidrift' : '111movies'
    const tryAlternate = () => switchSource(alternate, 'fallback')
    stopTracking = watchCinezo(playerFrame, item, {
      onPosition(value) {
        savePlaybackPosition(item, value)
        message('frameStatus', 'Progress · ' + Math.floor(value.currentTime / 60) + ' min')
        if (fallback) fallback.hidden = true
      },
      onError: tryAlternate,
      onSilent() {
        message('frameStatus', 'Playback not confirmed. If the video is unavailable, try another source.')
        if (!fallback) return
        fallback.textContent = `Try ${SOURCES[alternate]!.name}`
        fallback.onclick = tryAlternate
        fallback.hidden = false
      },
    })
  }
  playerFrame.title = [item?.title, playerTitle.textContent].filter((text,i,all) => text && all.indexOf(text) === i).join(' · ') || 'Video player'
  message('frameStatus', 'Loading player…')
  playerFrame.onload = () => message('frameStatus', cinezo ? 'Waiting for playback · Time tracking when available' : 'External player · Only the title or episode is saved')
  const other = document.getElementById('otherSource')
  if (other && !cinezo) {
    const alternative = Array.from(serverSelect.options).find(option => option.value !== serverSelect.value)
    if (alternative) {
      other.textContent = 'Not loading? Try ' + alternative.text
      other.onclick = () => changeSource(alternative.value)
      slowTimer = window.setTimeout(() => { other.hidden = false }, 8000)
    }
  }
  playerFrame.src = url
}

function loadFrame(item: WatchingSelection, episodeIndex?: number): void {
  const { prevEpBtn, nextEpBtn, serverSelect } = controls
  const anime = item.media_type === 'anime'
  const active = getActiveSource(anime)
  cancelPendingPlayback()
  const request = playbackRequest
  selection = item
  saveContinueWatching(item)
  serverSelect.replaceChildren()
  for (const [key, source] of Object.entries(SOURCES)) {
    if (anime && !source.getAnime) continue
    const option = document.createElement('option')
    option.value = key
    option.textContent = source.name + (key === 'cinezo' ? ' · Time tracking' : ' · Title only')
    serverSelect.append(option)
  }
  serverSelect.value = active
  const movie = episodeIndex === undefined
  const nextSeason = document.getElementById('nextSeasonPlayer')
  if (nextSeason) nextSeason.hidden = true
  const reload = document.getElementById('reloadSource')
  if (reload) reload.onclick = () => switchSource(serverSelect.value, 'manual')
  message('switchReason', '')
  message('frameStatus', 'Loading player…')
  prevEpBtn.hidden = nextEpBtn.hidden = movie
  controls.playerBackText.textContent = movie ? 'Details' : 'Episodes'
  document.getElementById('backToEpisodes')?.setAttribute('aria-label', movie ? 'Back to details' : 'Back to episodes')
  if (!movie) {
    const episodes = anime ? state.currentAnimeEpisodes : state.currentEpisodes
    prevEpBtn.disabled = episodeIndex === 0
    nextEpBtn.disabled = episodeIndex >= episodes.length - 1
    const numberAt = (i: number) => anime ? state.currentAnimeEpisodes[i]?.number : state.currentEpisodes[i]?.episode_number
    prevEpBtn.setAttribute('aria-label', 'Previous episode ' + (numberAt(episodeIndex - 1) ?? ''))
    nextEpBtn.setAttribute('aria-label', 'Next episode ' + (numberAt(episodeIndex + 1) ?? ''))
    const seasons = state.seasonNumbers ?? []
    const next = seasons[seasons.indexOf(item.season ?? -1) + 1]
    if (nextSeason && !anime && nextEpBtn.disabled && next != null && next > 0) {
      nextSeason.hidden = false
      nextSeason.textContent = 'View season ' + next
      nextSeason.onclick = () => { location.hash = '#/tv/' + item.tmdbId + '/season/' + next }
    }
    const list = document.getElementById('episodesContent')
    list?.querySelector('[aria-current]')?.removeAttribute('aria-current')
    list?.querySelectorAll('button[data-episode], :scope > button:not(.glass)')[episodeIndex]?.setAttribute('aria-current', 'true')
  }
  // Wait for the destination to be visible instead of racing a fixed timeout.
  void Promise.resolve(controls.onShowView('player')).then(() => {
    if (request === playbackRequest) switchSource(active, 'initial')
  })
}

export function initPlayer(dom: PlayerDom): void {
  cancelPendingPlayback()
  selection = undefined
  controls = dom
}

// Play Episode
export function playEpisode(idx: number, title: string | null = null): void {
  const ep = state.currentEpisodes[idx]
  if (!ep) {
    console.error('Episode not found at index', idx)
    return
  }

  state.currentEpIndex = idx
  if (title) {
    state._currentTitle = title
  }
  const epTitle = title ?? state._currentTitle ?? 'Unknown'
  controls.playerTitle.textContent = `S${state.currentSeason} E${ep.episode_number} – ${ep.name}`

  loadFrame({
    id: `tv-${state.currentSerieId}`,
    tmdbId: state.currentSerieId!,
    media_type: 'tv',
    title: epTitle,
    poster_path: state.currentPosterPath,
    season: state.currentSeason!,
    episode: ep.episode_number,
    nextEpisode: state.currentEpisodes[idx + 1]?.episode_number,
    nextSeason: idx === state.currentEpisodes.length - 1
      ? state.seasonNumbers?.find(n => n > (state.currentSeason ?? 0)) : undefined,
  }, idx)
  setViewTitle('player', `${epTitle} - S${state.currentSeason}E${ep.episode_number}`)
}

// Play Movie
export function playMovie(id: number, title: string): void {
  controls.playerTitle.textContent = title
  state.currentEpisodes = []
  state.currentEpIndex = null

  loadFrame({
    id: String(id),
    tmdbId: id,
    media_type: 'movie',
    title,
    poster_path: state.currentPosterPath,
  })
  setViewTitle('player', title)
}

// Play Anime
export function playAnime(idx: number, title: string | null = null): void {
  const epNum = state.currentAnimeEpisodes[idx]?.number
  if (!epNum) return
  state.currentAnimeEpIndex = idx
  const epTitle = title ?? state._currentAnimeTitle ?? 'Unknown'
  controls.playerTitle.textContent = `Episode ${epNum}`

  loadFrame({
    id: `anime-${state.currentAnimeId}`,
    tmdbId: state.currentAnimeId!,
    media_type: 'anime',
    title: epTitle,
    poster_path: state.currentPosterPath,
    episode: epNum,
    nextEpisode: state.currentAnimeEpisodes[idx + 1]?.number,
  }, idx)
  setViewTitle('player', `${epTitle} - Episode ${epNum}`)
}

// Source switching

export function changeSource(newKey: string): void {
  const saved = selection && getPlaybackPosition(historyEntry(selection.id) ?? {})
  if (saved && saved.currentTime > 0 && !saved.completed && newKey !== currentSource &&
    !window.confirm('Last position: ' + Math.floor(saved.currentTime / 60) + ' min ' + Math.floor(saved.currentTime % 60) + ' s. Switching may restart playback. Continue?')) {
    controls.serverSelect.value = currentSource
    return
  }
  switchSource(newKey, 'manual')
}

function switchSource(newKey: string, mode: 'initial' | 'manual' | 'fallback'): void {
  const source = isRegisteredSource(newKey) ? SOURCES[newKey] : undefined
  if (!source) {
    console.error(`Invalid source key: ${newKey}`)
    showToast(`Error: Source "${newKey}" not found`, 'error')
    return
  }

  const url = selection && sourceUrl(source, selection)
  if (!url) {
    controls.serverSelect.value = getActiveSource(selection?.media_type === 'anime')
    showToast('No compatible source found', 'warning')
    return
  }

  const open = (resolved: string) => {
    if (mode === 'manual') setActiveSource(newKey)
    currentSource = controls.serverSelect.value = newKey
    if (mode !== 'fallback') message('switchReason', '')
    restorePlayerFrame(resolved)
    if (mode !== 'initial') showToast(`Switched to ${source.name}`, 'info')
  }

  if (typeof url === 'string') return open(url)

  // VidRift resolves an AniList episode asynchronously. A later source choice,
  // episode change or exit supersedes both the lookup and its timeout.
  cancelPendingPlayback()
  const request = playbackRequest
  if (mode === 'initial') controls.playerFrame.removeAttribute('src')
  const status = document.getElementById('sourceStatus')
  if (status) status.hidden = false
  const unavailable = (reason: string) => {
    if (request !== playbackRequest) return
    message('switchReason', reason + ' Using VidEasy.')
    showToast(reason + ' Trying VidEasy.', 'warning')
    switchSource('videasy', 'fallback')
  }
  lookupTimer = window.setTimeout(() => unavailable('VidRift timed out.'), 6000)
  url.then(resolved => {
    if (request !== playbackRequest) return
    if (resolved) open(resolved)
    else unavailable('No verified VidRift match for this episode.')
  }, () => unavailable('VidRift lookup failed.'))
}

function moveEpisode(step: -1 | 1): void {
  const { currentEpIndex: tv, currentAnimeEpIndex: anime } = state
  if (tv != null && state.currentEpisodes[tv + step]) playEpisode(tv + step)
  else if (anime != null && state.currentAnimeEpisodes[anime + step]) playAnime(anime + step)
}

export const prevEpisode = () => moveEpisode(-1)
export const nextEpisode = () => moveEpisode(1)

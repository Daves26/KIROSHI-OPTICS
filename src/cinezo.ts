import type { PlaybackPosition, VideoSource } from './types.js'
import type { WatchingSelection } from './state.js'

export const CINEZO_ORIGIN = 'https://player.cinezo.live'

function embed(path: string): string {
  const url = new URL('/embed/' + path, CINEZO_ORIGIN)
  // The video canvas stays dark in both site themes.
  url.search = new URLSearchParams({
    primarycolor: '9d91ec', secondarycolor: '29185f', iconcolor: 'f5f5fc',
    font: 'Outfit', fontcolor: 'f5f5fc', fontsize: '20', opacity: '0.8',
    poster: 'true', pip: 'true', chromecast: 'true', servericon: 'true', setting: 'true',
  }).toString()
  if (globalThis.location?.protocol === 'https:') {
    url.searchParams.set('logourl', new URL('/icons/kiroshi_zen_logo.svg', globalThis.location.origin).href)
  }
  return url.href
}

export const cinezoSource: VideoSource = {
  name: 'Cinezo',
  getMovie: id => embed(`movie/${id}`),
  getTv: (id, season, episode) => embed(`tv/${id}/${season}/${episode}`),
  getAnime: (id, episode = 1) => embed(`anime/${id}/${episode}`),
}

function nonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) value = Number(value)
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function readEvent(raw: unknown, item: WatchingSelection) {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { return }
  }
  if (!raw || typeof raw !== 'object' || !('type' in raw) || raw.type !== 'PLAYER_EVENT' ||
      !('data' in raw) || !raw.data || typeof raw.data !== 'object') return
  const data = raw.data as Record<string, unknown>
  const id = item.media_type === 'anime' ? data.anilistId : data.tmdbId
  if (id != null && nonNegativeNumber(id) !== item.tmdbId) return
  if (item.season != null && data.season != null && nonNegativeNumber(data.season) !== item.season) return
  if (item.episode != null && data.episode != null && nonNegativeNumber(data.episode) !== item.episode) return
  return data
}

interface CinezoCallbacks {
  onPosition: (position: PlaybackPosition) => void
  onError: () => void
  onSilent: () => void
}

// Each subscription belongs to one frame navigation. Flush before replacing its source.
export function watchCinezo(frame: HTMLIFrameElement, item: WatchingSelection,
  { onPosition, onError, onSilent }: CinezoCallbacks): () => void {
  let pending: PlaybackPosition | undefined
  let lastWrite = -Infinity
  let lastDuration: number | undefined
  // Cross-origin error pages can fire 'load'. Silence alone never interrupts playback.
  const timer = window.setTimeout(onSilent, 10000)

  function flush(): void {
    if (!pending) return
    onPosition(pending)
    lastWrite = Date.now()
    pending = undefined
  }

  function receive(message: MessageEvent): void {
    if (message.origin !== CINEZO_ORIGIN || !frame.contentWindow || message.source !== frame.contentWindow) return
    const data = readEvent(message.data, item)
    if (!data) return
    const event = data.event
    if (event === 'error') return onError()
    if (event !== 'play' && event !== 'timeupdate' && event !== 'seeked' &&
        event !== 'pause' && event !== 'ended') return
    const duration = data.duration == null ? lastDuration : nonNegativeNumber(data.duration)
    if (!duration) return
    lastDuration = duration
    const time = event === 'ended' ? duration : nonNegativeNumber(data.currentTime)
    if (time == null) {
      if (event === 'pause') flush()
      return
    }
    // Initial metadata at t=0 should not erase a saved position.
    if (time === 0 && event !== 'seeked') return
    window.clearTimeout(timer)
    const currentTime = Math.min(time, duration)
    const completed = currentTime === duration
    pending = { currentTime, duration, completed, progress: currentTime / duration * 100 }
    if (event !== 'timeupdate' || completed || Date.now() - lastWrite >= 5000) flush()
  }

  window.addEventListener('message', receive)
  window.addEventListener('pagehide', flush)
  frame.addEventListener('error', onError)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('message', receive)
    window.removeEventListener('pagehide', flush)
    frame.removeEventListener('error', onError)
    flush()
  }
}

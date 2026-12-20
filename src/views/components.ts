import type { MediaItem, NormalizedAnime, TmdbMedia, TmdbEpisode, ContinueWatchingItem, AniListDetailResponse, MediaType } from '../types.js'
import { CLASSES, IMG_BASE } from '../constants.js'
import { getPlaybackPosition, removeFromContinueWatching, state } from '../state.js'
import { escHtml, getPosterSize } from './utils.js'
import { bindSave, icon, navigateInPlace } from './ui.js'
import { onOpenAnime, onOpenDetail, onOpenAnimeEpisode, onPlayEpisode } from './context.js'

function cardShell(item: Pick<MediaItem, 'id' | 'title' | 'poster_path' | 'media_type'>, meta: string, resume = false): HTMLElement {
  const { title, media_type: type, id, poster_path: path } = item
  const poster = path?.startsWith('/') ? `${IMG_BASE}/${getPosterSize()}${path}` : path
  const card = document.createElement('article')
  card.className = CLASSES.RESULT_CARD
  card.dataset.id = String(id)
  card.dataset.mediaType = type
  card.innerHTML = `
    <a class="card-open" href="#/${type}/${id}" aria-label="${resume ? 'Continue watching' : 'View'} ${escHtml(title)}">
      <div class="result-poster">
        ${icon('scan')}
        ${poster ? `<img src="${escHtml(poster)}" alt="" width="342" height="513" loading="lazy" decoding="async">` : ''}
      </div>
      <div class="result-info">
        <span class="result-title" title="${escHtml(title)}">${escHtml(title)}</span>
        <span class="result-meta">${meta}</span>
      </div>
    </a>`
  const img = card.querySelector('img')
  if (img) {
    const reveal = () => {
      if (img.naturalWidth) img.classList.add('loaded')
      else img.remove()
    }
    if (img.complete) reveal()
    else {
      img.onload = reveal
      img.onerror = reveal
    }
  }
  return card
}

export function buildResultCard(item: MediaItem | NormalizedAnime | TmdbMedia, removable = false): HTMLElement {
  const type: MediaType = item.media_type === 'tv' || item.media_type === 'anime' ? item.media_type : 'movie'
  const title = item.title || ('name' in item && item.name) || 'Untitled'
  const year = ('year' in item && item.year) || ('release_date' in item && item.release_date?.slice(0, 4)) ||
    ('first_air_date' in item && item.first_air_date?.slice(0, 4)) || ''
  const rating = ('vote_average' in item && item.vote_average?.toFixed(1)) || ('rating' in item && item.rating) || ''
  const path = item.poster_path || ('posterUrl' in item && item.posterUrl) || ('backdrop_path' in item && item.backdrop_path) || null
  const media = { id: item.id, title, media_type: type, poster_path: path, year, rating }
  const label = type === 'tv' ? 'Series' : type === 'anime' ? 'Anime' : 'Movie'
  const card = cardShell(media, `
    <span class="card-kind">${label}</span>
    ${year ? `<span>${escHtml(String(year))}</span>` : ''}
    ${rating && rating !== '0.0' ? `<span class="score">${icon('star')}${escHtml(String(rating))}</span>` : ''}`)
  card.querySelector('a')!.onclick = event => navigateInPlace(event, () => {
    if (type === 'anime') onOpenAnime(item.id)
    else onOpenDetail(item.id, type)
  })
  if (!removable) {
    const save = document.createElement('button')
    save.className = CLASSES.FAV_BTN
    bindSave(save, media)
    card.append(save)
  }
  return card
}

export function addRemoveButton(card: HTMLElement, label: string, remove: () => void): void {
  const button = document.createElement('button')
  button.className = 'remove-btn'
  button.setAttribute('aria-label', label)
  button.innerHTML = icon('cross')
  button.onclick = () => {
    const next = card.nextElementSibling ?? card.previousElementSibling
    const fallback = card.closest('#continueWatching') ? 'heroDetails' : 'backToHomeFavs'
    const target = next?.querySelector('a') ?? document.getElementById(fallback)
    const container = card.parentElement!
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !!card.animate
    const positions = new Map<Element, DOMRect>()
    if (animate) {
      for (const sibling of container.children) {
        const rect = sibling.getBoundingClientRect()
        if (rect.bottom > 0 && rect.top < innerHeight) positions.set(sibling, rect)
      }
    }
    remove()
    if (card.isConnected) return
    if (target?.isConnected) target.focus({ preventScroll: true })
    for (const [sibling, from] of positions) {
      if (!sibling.isConnected) continue
      const to = sibling.getBoundingClientRect()
      if (from.left === to.left && from.top === to.top) continue
      // A card wrapping to the previous row fades in instead of flying across the screen.
      const first = from.top === to.top ? { transform: `translateX(${from.left - to.left}px)` } : { opacity: 0 }
      sibling.animate([first, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'ease-out' })
    }
  }
  card.append(button)
}

export function buildContinueWatchingCard(item: ContinueWatchingItem): HTMLElement {
  const id = item.tmdbId || Number(item.id)
  const episode = item.media_type === 'anime' ? `Episode ${item.episode || 1}` :
    item.media_type === 'tv' ? `S${item.season || 1} · E${item.episode || 1}` : 'Movie'
  const card = cardShell({ ...item, id }, `${icon('play')}${episode}`, true)
  const position = getPlaybackPosition(item)
  if (position) {
    const bar = document.createElement('progress')
    bar.className = 'watch-progress'
    bar.max = 100
    bar.value = position.progress
    bar.setAttribute('aria-label', 'Playback progress')
    card.querySelector('.result-poster')!.append(bar)
    const label = position.completed ? 'Watched' : `${Math.floor(position.progress)}%`
    card.querySelector('.result-meta')!.append(` · ${label}`)
    card.querySelector('a')!.setAttribute('aria-label', `Continue watching ${item.title}, ${episode}, ${label}`)
  }
  addRemoveButton(card, `Remove ${item.title} from Continue Watching`, () => removeFromContinueWatching(item.id))
  card.querySelector('a')!.onclick = event => navigateInPlace(event, () => {
    if (item.media_type === 'anime') {
      state.pendingAnimeResume = { episode: item.episode || 1 }
      onOpenAnime(id)
    } else if (item.media_type === 'tv') {
      onOpenDetail(id, 'tv', { season: item.season || 1, episode: item.episode || 1, title: item.title })
    } else {
      onOpenDetail(id, 'movie')
    }
  })
  return card
}

function episodeButton(number: number, name: string, image: string | null, subtitle: string, description: string): HTMLButtonElement {
  const item = document.createElement('button')
  item.className = CLASSES.EPISODE_ITEM
  item.setAttribute('aria-label', `Play episode ${number}: ${name}`)
  item.innerHTML = `
    <span class="ep-thumb">
      ${image ? `<img src="${escHtml(image)}" alt="" width="300" height="169" loading="lazy">` : ''}
      ${icon('play')}
    </span>
    <span class="ep-body">
      <span class="ep-num">${escHtml(subtitle)}</span>
      <span class="ep-name">${escHtml(name)}</span>
      ${description ? `<span class="ep-desc">${escHtml(description)}</span>` : ''}
    </span>`
  return item
}

export function buildEpisodeItem(ep: TmdbEpisode, idx: number): HTMLElement {
  const thumb = ep.still_path ? `${IMG_BASE}/w300${ep.still_path}` : null
  const item = episodeButton(ep.episode_number, ep.name || 'Untitled', thumb,
    `E${ep.episode_number}${ep.runtime ? ` · ${ep.runtime} min` : ''}`, ep.overview)
  item.onclick = () => onPlayEpisode(idx, state._currentTitle ?? '')
  return item
}

export function buildAnimeEpisodeItem(ep: { number: number; name: string }, idx: number, data: AniListDetailResponse): HTMLElement {
  const item = episodeButton(ep.number, ep.name, data.banner_path ?? data.posterUrl, data.format || 'Anime', '')
  item.onclick = () => onOpenAnimeEpisode(idx, data.title)
  return item
}

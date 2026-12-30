import type { MediaItem, NormalizedAnime, TmdbMedia, TmdbEpisode, ContinueWatchingItem, AniListDetailResponse, MediaType } from '../types.js'
import { CLASSES, IMG_BASE, limitedNetwork } from '../constants.js'
import { showToast } from '../toast.js'
import { hideFromContinueWatching, getPlaybackPosition, removeFromContinueWatching, state } from '../state.js'
import { escHtml } from './utils.js'
import { bindSave, icon, navigateInPlace } from './ui.js'
import { actions } from './context.js'

let posterBatch = 0
let posterBatchQueued = false

function firstVisiblePosterBudget(): number {
  const cols = innerWidth < 540 ? 3 : innerWidth < 680 ? 4 : innerWidth < 820 ? 4 : innerWidth < 1020 ? 5 : innerWidth < 1500 ? 6 : 7
  return cols * 2
}

function takeEagerPosterSlot(): boolean {
  if (!posterBatchQueued) {
    posterBatchQueued = true
    queueMicrotask(() => {
      posterBatchQueued = false
      posterBatch = 0
    })
  }
  return posterBatch++ < firstVisiblePosterBudget()
}

function cardShell(item: Pick<MediaItem, 'id' | 'title' | 'poster_path' | 'media_type'>, meta: string, resume = false, context = ''): HTMLElement {
  const { title, media_type: type, id, poster_path: path } = item
  const limited = limitedNetwork()
  const tmdb = path?.startsWith('/')
  const poster = tmdb ? IMG_BASE + (innerWidth < 640 || limited ? '/w185' : '/w342') + path : path
  const eager = !!poster && takeEagerPosterSlot()
  const card = document.createElement('article')
  card.className = CLASSES.RESULT_CARD
  card.dataset.id = String(id)
  card.dataset.mediaType = type
  card.innerHTML = `
    <a class="card-open" href="#/${type}/${id}" aria-label="${resume ? 'Continue watching' : 'View'} ${escHtml(title + context)}">
      <div class="result-poster">
        ${icon('scan')}
        ${poster ? `<img ${tmdb ? 'crossorigin' : ''} alt="" width="342" height="513" loading="${eager ? 'eager' : 'lazy'}" fetchpriority="low" decoding="async">` : ''}
      </div>
      <div class="result-info">
        <span class="result-title" title="${escHtml(title)}">${escHtml(title)}</span>
        <span class="result-meta">${meta}</span>
      </div>
    </a>`
  const img = card.querySelector('img')
  if (img && poster) {
    const reveal = () => {
      if (img.naturalWidth) img.classList.add('loaded')
      else img.remove()
    }
    // Attach before src/srcset so a cached decode cannot finish before the handler exists.
    img.onload = img.onerror = reveal
    if (tmdb && !limited) {
      img.sizes = 'auto, (max-width: 540px) 31vw, (max-width: 820px) 23vw, (max-width: 1020px) 18vw, min(15vw, 240px)'
      img.srcset = [185, 342, 500, 780].map(w => IMG_BASE + '/w' + w + path + ' ' + w + 'w').join(', ')
    }
    if (limited && !eager && 'IntersectionObserver' in window) {
      // Native lazy loading may start several screens of posters at once on 3G.
      // Eager posters assign src immediately so the first paint does not wait on the observer.
      img.fetchPriority = 'low'
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        img.src = poster
        if (img.complete && img.naturalWidth) reveal()
      }, { rootMargin: '60px' })
      observer.observe(img)
    } else {
      img.src = poster
      if (img.complete && img.naturalWidth) reveal()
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
  const score = rating && rating !== '0.0' ? String(rating) : ''
  const card = cardShell(media, `
    <span class="card-kind">${label}</span>
    ${year ? `<span>${escHtml(String(year))}</span>` : ''}
    ${score ? `<span class="score">${icon('star')}${escHtml(score)}</span>` : ''}`, false, ', ' + [label, year, score].filter(Boolean).join(', '))
  card.querySelector('a')!.onclick = event => navigateInPlace(event, () => {
    if (type === 'anime') actions.onOpenAnime(item.id)
    else actions.onOpenDetail(item.id, type)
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
    const visible = Array.from(card.parentElement!.children).filter(el => !el.hasAttribute('hidden'))
    const index = visible.indexOf(card)
    const next = visible[index + 1] ?? visible[index - 1]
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
    if (target?.isConnected && target.getClientRects().length) target.focus()
    else document.getElementById('mainContent')?.focus()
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
  function resume(number: number) {
    if (item.media_type === 'anime') {
      state.pendingAnimeResume = { episode: number }
      actions.onOpenAnime(id)
    } else if (item.media_type === 'tv') {
      actions.onOpenDetail(id, 'tv', { season: item.season ?? 1, episode: number, title: item.title })
    } else {
      actions.onOpenDetail(id, 'movie', true)
    }
  }
  const episode = item.media_type === 'anime' ? `Episode ${item.episode || 1}` :
    item.media_type === 'tv' ? `S${item.season ?? 1} · E${item.episode || 1}` : 'Movie'
  const card = cardShell({ ...item, id }, `${icon('play')}${episode}`, true)
  card.querySelector('a')!.href += item.media_type === 'movie' ? '/play' :
    (item.media_type === 'tv' ? '/season/' + (item.season ?? 1) : '') + '/episode/' + (item.episode ?? 1)
  const position = getPlaybackPosition(item)
  if (position) {
    const bar = document.createElement('progress')
    bar.className = 'watch-progress'
    bar.max = 100
    bar.value = position.progress
    bar.setAttribute('aria-label', 'Playback progress')
    card.querySelector('.result-poster')!.append(bar)
    const label = position.completed ? 'Watched' : `${Math.floor(position.progress)}%`
    const remaining = Math.ceil((position.duration - position.currentTime) / 60)
    card.querySelector('.result-meta')!.append(' · ' + label + (position.completed ? '' : ' · ' + remaining + ' min left'))
    if (position.completed && item.nextSeason && Number.isSafeInteger(item.nextSeason)) {
      const season = document.createElement('a')
      season.className = 'row-more'
      season.href = '#/tv/' + id + '/season/' + item.nextSeason
      season.textContent = 'Season ' + item.nextSeason
      card.append(season)
    } else if (position.completed && item.nextEpisode && Number.isSafeInteger(item.nextEpisode)) {
      const next = document.createElement('button')
      next.className = 'row-more'
      next.textContent = 'Next · E' + item.nextEpisode
      next.onclick = () => resume(item.nextEpisode!)
      card.append(next)
    }
    const action = position.completed ? 'Replay' : 'Continue watching'
    card.querySelector('a')!.setAttribute('aria-label', `${action} ${item.title}, ${episode}, ${label}`)
  }
  addRemoveButton(card, 'Hide ' + item.title + ' from Continue Watching', () => {
    if (!hideFromContinueWatching(item.id)) {
      showToast('Could not hide title. Check browser storage.', 'error')
      return
    }
    const toast = showToast('Hidden. Progress kept.', 'info', 10000)
    const erase = document.createElement('button')
    erase.textContent = 'Delete progress'
    erase.onclick = () => {
      if (!window.confirm('Delete all saved progress for “' + item.title + '”?')) return
      if (!removeFromContinueWatching(item.id)) showToast('Could not delete progress.', 'error')
      else toast.querySelector<HTMLButtonElement>('.toast-close')?.click()
    }
    toast.querySelector('.toast-close')?.before(erase)
  })
  card.querySelector('a')!.onclick = event => navigateInPlace(event, () => resume(item.episode || 1))
  return card
}

function episodeButton(number: number, name: string, image: string | null, subtitle: string, description: string): HTMLButtonElement {
  const item = document.createElement('button')
  item.className = CLASSES.EPISODE_ITEM
  item.dataset.episode = String(number)
  item.setAttribute('aria-label', 'Play episode ' + number + (name === 'Episode ' + number ? '' : ': ' + name))
  item.setAttribute('aria-describedby', 'meta-' + number + (description ? ' desc-' + number : ''))
  item.innerHTML = `
    <span class="ep-thumb">
      ${image ? `<img ${image.startsWith(IMG_BASE) ? 'crossorigin' : ''} src="${escHtml(image)}" alt="" width="300" height="169" loading="lazy">` : ''}
      ${icon('play')}
    </span>
    <span class="ep-body">
      <span class="ep-num" id="meta-${number}">${escHtml(subtitle)}</span>
      <span class="ep-name">${escHtml(name)}</span>
      ${description ? `<span class="ep-desc" id="desc-${number}">${escHtml(description)}</span>` : ''}
    </span>`
  return item
}

export function buildEpisodeItem(ep: TmdbEpisode, idx: number): HTMLButtonElement {
  const thumb = ep.still_path ? `${IMG_BASE}/w300${ep.still_path}` : null
  const item = episodeButton(ep.episode_number, ep.name || 'Untitled', thumb,
    `E${ep.episode_number}${ep.runtime ? ` · ${ep.runtime} min` : ''}`, ep.overview)
  item.onclick = () => actions.onPlayEpisode(idx, state._currentTitle ?? '')
  return item
}

export function buildAnimeEpisodeItem(ep: { number: number; name: string }, idx: number, data: AniListDetailResponse): HTMLButtonElement {
  const item = episodeButton(ep.number, ep.name, data.banner_path ?? data.poster_path, data.format || 'Anime', '')
  item.onclick = () => actions.onOpenAnimeEpisode(idx, data.title)
  return item
}

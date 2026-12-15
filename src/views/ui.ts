import { CLASSES } from '../constants.js'
import { getFavorites, isFavorite, mediaKey, toggleFavorite } from '../state.js'
import { showToast } from '../toast.js'
import type { MediaItem } from '../types.js'

export function icon(name: 'back' | 'forward' | 'heart' | 'check' | 'star' | 'cross' | 'play' | 'scan'): string {
  return `<svg aria-hidden="true"><use href="#${name}"/></svg>`
}

export function buildSkeletonCard(): HTMLElement {
  const card = document.createElement('div')
  card.className = `${CLASSES.RESULT_CARD} skeleton-card`
  card.setAttribute('aria-hidden', 'true')
  card.innerHTML = '<div class="result-poster skeleton"></div><div class="result-info"></div>'
  return card
}

export function buildDetailSkeleton(): HTMLElement {
  const container = document.createElement('div')
  container.className = 'movie-detail detail-skeleton'
  container.setAttribute('aria-hidden', 'true')
  container.innerHTML = `
    <div class="movie-poster skeleton"></div>
    <div class="movie-info">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>`
  return container
}

export function buildEpisodeSkeleton(): DocumentFragment {
  const fragment = document.createDocumentFragment()
  for (let i = 0; i < 6; i++) {
    const card = document.createElement('div')
    card.className = 'episode-item skeleton'
    card.setAttribute('aria-hidden', 'true')
    fragment.appendChild(card)
  }
  return fragment
}

// Keep links usable in a new tab, including modified clicks.
export function navigateInPlace(event: MouseEvent, open: () => void): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  open()
}

function paintSave(button: HTMLButtonElement, saved: boolean): void {
  const compact = button.classList.contains(CLASSES.FAV_BTN)
  const label = saved ? 'Remove from' : 'Add to'
  button.setAttribute('aria-pressed', String(saved))
  button.setAttribute('aria-label', `${label} watchlist — ${button.dataset.title}`)
  button.innerHTML = compact ? icon('heart') :
    `${icon(saved ? 'check' : 'heart')}<span>${saved ? 'Saved' : 'Save'}</span>`
}

export function bindSave(button: HTMLButtonElement, item: MediaItem): void {
  button.dataset.favorite = mediaKey(item)
  button.dataset.title = item.title
  paintSave(button, isFavorite(item))
  button.onclick = () => {
    try {
      const saved = toggleFavorite(item)
      if (button.getAttribute('aria-pressed') !== String(saved)) paintSave(button, saved)
      showToast(saved ? `Added “${item.title}” to Watchlist` : `Removed “${item.title}” from Watchlist`, saved ? 'success' : 'info')
    } catch {
      showToast('Could not update Watchlist. Check browser storage and try again.', 'error')
    }
  }
}

export function updateAllFavIcons(): void {
  const favorites = getFavorites()
  for (const btn of document.querySelectorAll<HTMLButtonElement>('button[data-favorite]')) {
    const saved = !!favorites[btn.dataset.favorite!]
    if (btn.getAttribute('aria-pressed') !== String(saved)) paintSave(btn, saved)
  }
}

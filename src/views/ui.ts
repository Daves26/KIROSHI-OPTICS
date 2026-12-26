import { CLASSES } from '../constants.js'
import { getFavorites, isFavorite, mediaKey, toggleFavorite } from '../state.js'
import { showToast } from '../toast.js'
import type { MediaItem } from '../types.js'

export function icon(name: 'back' | 'forward' | 'heart' | 'check' | 'star' | 'cross' | 'play' | 'scan'): string {
  return `<svg aria-hidden="true"><use href="#${name}"/></svg>`
}

export function showCardSkeletons(grid: HTMLElement, count: number): void {
  grid.innerHTML = `<div class="${CLASSES.RESULT_CARD} skeleton-card" aria-hidden="true">
    <div class="result-poster skeleton"></div><div class="result-info"></div>
  </div>`.repeat(count)
}

export const detailSkeleton = `
  <div class="movie-detail detail-skeleton" aria-hidden="true">
    <div class="movie-poster skeleton"></div>
    <div class="movie-info">${'<div class="skeleton"></div>'.repeat(3)}</div>
  </div>`

export const episodeSkeleton = '<div class="episode-item skeleton" aria-hidden="true"></div>'.repeat(6)

// Keep links usable in a new tab, including modified clicks.
export function navigateInPlace(event: MouseEvent, open: () => void): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  open()
}

function paintSave(button: HTMLButtonElement, saved: boolean): void {
  const compact = button.classList.contains(CLASSES.FAV_BTN)
  const label = compact ? 'Watchlist' : saved ? 'Saved' : 'Save'
  button.setAttribute('aria-pressed', String(saved))
  button.setAttribute('aria-label', `${label} — ${button.dataset.title}`)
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

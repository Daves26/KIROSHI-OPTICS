import { getFavorites, removeFromFavorites } from '../state.js'
import { dom, onShowView } from './context.js'
import { addRemoveButton, buildResultCard } from './components.js'
import { resetSearchSession } from './search.js'
import { icon } from './ui.js'
import { showToast } from '../toast.js'

export function renderFavorites(): void {
  const grid = dom.favsGrid!
  const favorites = getFavorites()
  if (!Object.keys(favorites).length) {
    grid.innerHTML = `<div class="empty" role="status">${icon('heart')}
      <h2>Your watchlist is empty</h2><p>Save a movie, series or anime to find it here.</p></div>`
    return
  }

  // Keep existing links, images and keyboard focus when a title is removed.
  const existing = new Set<string>()
  for (const card of grid.querySelectorAll<HTMLElement>(':scope > *')) {
    const key = card.dataset.key
    if (key && favorites[key]) existing.add(key)
    else card.remove()
  }
  for (const [key, item] of Object.entries(favorites)) {
    if (existing.has(key)) continue
    const card = buildResultCard(item, true)
    card.dataset.key = key
    addRemoveButton(card, `Remove ${item.title} from watchlist`, () => {
      try {
        removeFromFavorites(item)
      } catch {
        showToast('Unable to remove the title. Check browser storage and try again.', 'error')
      }
    })
    grid.append(card)
  }
}

export function goHome(): void {
  resetSearchSession()
  onShowView('home')
}

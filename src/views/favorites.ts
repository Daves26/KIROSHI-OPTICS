import { getFavorites, removeFromFavorites, restoreFavorite } from '../state.js'
import { dom, actions } from './context.js'
import { addRemoveButton, buildResultCard } from './components.js'
import { resetSearchSession } from './search.js'
import { icon } from './ui.js'
import { showToast } from '../toast.js'

export function renderFavorites(): void {
  const grid = dom.favsGrid
  const favorites = getFavorites()
  const query = document.querySelector<HTMLInputElement>('#listQuery')
  const order = document.querySelector<HTMLSelectElement>('#listOrder')
  if (query) query.oninput = renderFavorites
  if (order && !order.onchange) {
    try { order.value = localStorage.getItem('kiroshi_order') === 'title' ? 'title' : 'date' } catch {}
    order.onchange = () => {
      try { localStorage.setItem('kiroshi_order', order.value) } catch {}
      renderFavorites()
    }
  }
  const entries = Object.entries(favorites).reverse()
  if (order?.value === 'title') entries.sort((a,b) => a[1].title.localeCompare(b[1].title))
  const shown = entries.filter(([,item]) => item.title.toLowerCase().includes(query?.value.trim().toLowerCase() ?? ''))
  const count = document.getElementById('listCount')
  if (count) count.textContent = shown.length + ' of ' + entries.length + ' saved'
  if (!entries.length) {
    grid.innerHTML = `<div class="empty" role="status">${icon('heart')}
      <h2>Your watchlist is empty</h2><p>Save a movie, series or anime to find it here.</p><button class="glass">Explore catalog</button></div>`
    grid.querySelector('button')!.onclick = goHome
    return
  }

  if (!shown.length) {
    grid.innerHTML = '<p class="empty">No saved titles match your search.</p>'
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
        const index = Object.keys(getFavorites()).indexOf(key)
        if (!removeFromFavorites(item)) return
        const toast = showToast('Removed “' + item.title + '”', 'info', 9000)
        const undo = document.createElement('button')
        undo.textContent = 'Undo'
        undo.onclick = () => {
          try {
            restoreFavorite(item, index)
            toast.querySelector<HTMLButtonElement>('.toast-close')?.click()
            grid.querySelector<HTMLElement>('[data-key="' + key + '"] a')?.focus()
          } catch { showToast('Could not restore title.', 'error') }
        }
        toast.querySelector('.toast-close')?.before(undo)
      } catch {
        showToast('Unable to remove the title. Check browser storage and try again.', 'error')
      }
    })
    grid.append(card)
  }
  const cards = new Map(Array.from(grid.children, child => [(child as HTMLElement).dataset.key, child as HTMLElement]))
  const visible = new Set(shown.map(([id]) => id))
  for (const [key,card] of cards) card.hidden = !key || !visible.has(key)
  shown.forEach(([key], index) => {
    const card = cards.get(key)!
    if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] ?? null)
  })
}

export function goHome(): void {
  resetSearchSession()
  actions.onShowView('home')
}

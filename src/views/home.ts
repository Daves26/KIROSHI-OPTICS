import { CATEGORIES, fetchCategoryPage, type Category } from '../categories.js'
import { limitedNetwork, SKELETON_COUNT_HOME } from '../constants.js'
import { getContinueWatching } from '../state.js'
import { dom, actions } from './context.js'
import { buildContinueWatchingCard, buildResultCard } from './components.js'
import { showCardSkeletons, icon, navigateInPlace } from './ui.js'
import { initHero } from './hero.js'

let shelfResize: ResizeObserver | undefined
function watchShelf(shelf: HTMLElement): void {
  shelfResize ??= new ResizeObserver(entries => {
    requestAnimationFrame(() => {
      for (const entry of entries) {
        const target = entry.target as HTMLElement
        if (target.isConnected) updatePager(target)
      }
    })
  })
  shelfResize.observe(shelf)
}

const firstRows = ['popular-movies', 'trending', 'top-series', 'trending-anime']

export function loadHomeRows(): void {
  const home = dom.homeRows
  initHero(dom.hero)
  const skip = document.getElementById('skipFeature')
  if (skip) skip.onclick = () => {
    const first = home.querySelector<HTMLElement>('.card-open') ?? home.querySelector<HTMLElement>('h2')
    first?.focus()
  }
  const pending = new WeakMap<Element, () => void>()
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      pending.get(target)?.()
      pending.delete(target)
    }
  }, { rootMargin: limitedNetwork() ? '0px' : '200px' })
  window.addEventListener('pagehide', event => {
    if (!event.persisted) observer.disconnect()
  })
  const ordered = [...CATEGORIES].sort((a, b) => priority(a.id) - priority(b.id))
  for (const category of ordered) {
    const row = document.createElement('section')
    row.className = 'home-row'
    const content = buildShelf(row, category.title, category.id)
    pending.set(row, () => loadShelf(category, content))
    home.append(row)
    observer.observe(row)
  }
  refreshContinueWatchingRow()
}

function priority(id: string): number {
  const index = firstRows.indexOf(id)
  return index < 0 ? firstRows.length : index
}

export function refreshContinueWatchingRow(): void {
  const home = dom.homeRows
  const items = getContinueWatching()
  let row = home.querySelector<HTMLElement>('#continueWatching')
  if (!items.length) {
    row?.remove()
    return
  }
  if (!row) {
    row = document.createElement('section')
    row.id = 'continueWatching'
    row.className = 'home-row'
    buildShelf(row, 'Continue Watching')
    home.prepend(row)
  }
  const shelf = row.querySelector<HTMLElement>('.row-content')!
  const existing = new Map(Array.from(shelf.children, el => [(el as HTMLElement).dataset.key, el]))
  items.forEach((item, index) => {
    const key = `${item.id}-${item.watchedAt}`
    const card = existing.get(key) ?? buildContinueWatchingCard(item)
    existing.delete(key)
    card.setAttribute('data-key', key)
    if (shelf.children[index] !== card) shelf.insertBefore(card, shelf.children[index] ?? null)
  })
  existing.forEach(card => card.remove())
  updatePager(shelf)
}

async function loadShelf(category: Category, shelf: HTMLElement): Promise<void> {
  showCardSkeletons(shelf, SKELETON_COUNT_HOME)
  shelf.setAttribute('aria-busy', 'true')
  try {
    const { items, hasMore } = await fetchCategoryPage(category, 1)
    shelf.replaceChildren(...items.map(item => buildResultCard(item)))
    if (!items.length) {
      shelf.innerHTML = '<p class="empty">No titles found. <button class="glass">Explore more</button></p>'
      shelf.querySelector('button')!.onclick = () => actions.onOpenCategory(hasMore ? category.id : category.id === 'trending' ? 'popular-movies' : 'trending')
    }
  } catch {
    shelf.innerHTML = '<div class="empty">Could not load these titles. <button class="glass">Try again</button></div>'
    shelf.querySelector('button')!.onclick = () => loadShelf(category, shelf)
  } finally {
    shelf.setAttribute('aria-busy', 'false')
    updatePager(shelf)
  }
}

function updatePager(shelf: HTMLElement): void {
  const pager = shelf.parentElement!.querySelector<HTMLElement>('.pager')!
  const end = shelf.scrollWidth - shelf.clientWidth
  pager.hidden = end < 2
  pager.querySelector<HTMLButtonElement>('.prev')!.disabled = shelf.scrollLeft < 2
  pager.querySelector<HTMLButtonElement>('.next')!.disabled = shelf.scrollLeft >= end - 2
}

// One responsive row for the home page, seasons, cast and related titles.
let shelfId = 0
export function buildShelf(section: HTMLElement, title: string, categoryId?: string): HTMLElement {
  const header = document.createElement('div')
  header.className = 'row-header'
  const heading = document.createElement('h2')
  heading.textContent = title
  heading.tabIndex = -1
  header.append(heading)
  const skip = document.createElement('button')
  skip.className = 'skip-link'
  skip.textContent = 'Skip ' + title
  skip.onclick = () => {
    const headings = Array.from(document.querySelectorAll<HTMLElement>('.view.active h2')).filter(h => h.getClientRects().length)
    const target = headings[headings.indexOf(heading) + 1] ?? document.querySelector<HTMLElement>('.gh-link')
    target?.focus()
  }
  header.append(skip)
  if (categoryId) {
    const more = document.createElement('a')
    more.className = 'row-more'
    more.href = `#/category/${categoryId}`
    more.setAttribute('aria-label', `View more ${title}`)
    more.innerHTML = `View more ${icon('forward')}`
    more.onclick = event => navigateInPlace(event, () => actions.onOpenCategory(categoryId))
    header.append(more)
  }
  const pager = document.createElement('div')
  pager.className = 'pager glass row-nav'
  pager.hidden = true
  pager.innerHTML = `
    <button class="prev" aria-label="Previous">${icon('back')}</button>
    <button class="next" aria-label="Next">${icon('forward')}</button>`
  header.append(pager)
  const shelf = document.createElement('div')
  shelf.className = 'row-content'
  shelf.id = 'shelf-' + ++shelfId
  for (const button of pager.querySelectorAll('button')) {
    button.setAttribute('aria-controls', shelf.id)
    button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · ' + title)
  }
  shelf.setAttribute('aria-label', title)
  shelf.setAttribute('role', 'group')
  section.append(header, shelf)
  const move = (dir: number) => shelf.scrollBy({ left: dir * shelf.clientWidth })
  pager.querySelector<HTMLButtonElement>('.prev')!.onclick = () => move(-1)
  pager.querySelector<HTMLButtonElement>('.next')!.onclick = () => move(1)
  shelf.onscroll = () => updatePager(shelf)
  // One observer covers home rows, seasons, cast and related titles.
  watchShelf(shelf)
  return shelf
}

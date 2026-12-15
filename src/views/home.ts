import { CATEGORIES, fetchCategoryPage, type Category } from '../categories.js'
import { ROW_OBSERVER_MARGIN, SKELETON_COUNT_HOME } from '../constants.js'
import { getContinueWatching } from '../state.js'
import { dom, onOpenCategory } from './context.js'
import { buildContinueWatchingCard, buildResultCard } from './components.js'
import { buildSkeletonCard, icon, navigateInPlace } from './ui.js'
import { initHero } from './hero.js'

const firstRows = ['popular-movies', 'trending', 'top-series', 'trending-anime']

export function loadHomeRows(): void {
  const home = dom.homeRows!
  initHero(dom.hero!)
  const pending = new WeakMap<Element, () => void>()
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      pending.get(target)?.()
      pending.delete(target)
    }
  }, { rootMargin: ROW_OBSERVER_MARGIN })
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
  const home = dom.homeRows!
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
  shelf.replaceChildren(...Array.from({ length: SKELETON_COUNT_HOME }, buildSkeletonCard))
  shelf.setAttribute('aria-busy', 'true')
  try {
    const { items } = await fetchCategoryPage(category, 1)
    shelf.replaceChildren(...items.map(item => buildResultCard(item)))
    if (!items.length) shelf.innerHTML = '<p class="empty">No titles found.</p>'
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
export function buildShelf(section: HTMLElement, title: string, categoryId?: string): HTMLElement {
  const header = document.createElement('div')
  header.className = 'row-header'
  const heading = document.createElement('h2')
  heading.textContent = title
  header.append(heading)
  if (categoryId) {
    const more = document.createElement('a')
    more.className = 'row-more'
    more.href = `#/category/${categoryId}`
    more.setAttribute('aria-label', `View more ${title}`)
    more.innerHTML = `View more ${icon('forward')}`
    more.onclick = event => navigateInPlace(event, () => onOpenCategory(categoryId))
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
  shelf.setAttribute('aria-label', title)
  shelf.setAttribute('role', 'group')
  section.append(header, shelf)
  const move = (dir: number) => shelf.scrollBy({ left: dir * shelf.clientWidth })
  pager.querySelector<HTMLButtonElement>('.prev')!.onclick = () => move(-1)
  pager.querySelector<HTMLButtonElement>('.next')!.onclick = () => move(1)
  shelf.onscroll = () => updatePager(shelf)
  // No per-row window listeners. Unreferenced rows and their observers can be collected together.
  new ResizeObserver(() => updatePager(shelf)).observe(shelf)
  return shelf
}

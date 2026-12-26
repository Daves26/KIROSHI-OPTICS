// The same title URL can appear in the hero, several shelves and search results.
// Remember the activating control, not just the destination.
export interface ReturnLink {
  link: HTMLAnchorElement
  href: string
  group: HTMLElement | null
}
let activatingLink: HTMLAnchorElement | null = null

export function navigateInPlace(event: MouseEvent, open: () => void): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  const previous = activatingLink
  activatingLink = event.currentTarget instanceof HTMLAnchorElement ? event.currentTarget : null
  try { open() } finally { activatingLink = previous }
}

export function captureReturnLink(view: HTMLElement, route: string | null): ReturnLink | null {
  // A touch activation needn't focus its anchor. For history-forward there
  // is no activation, but the previously restored link may still have focus.
  const focused = document.activeElement?.closest('a')
  const link = activatingLink ?? (focused?.getAttribute('href') === route ? focused : null)
  const href = link?.getAttribute('href')
  if (!link || !href || !view.contains(link)) return null
  return { link, href, group: link.closest<HTMLElement>('.row-content, .results-grid') }
}

export function resolveReturnLink(origin: ReturnLink | null, view: HTMLElement): HTMLAnchorElement | null {
  if (!origin) return null
  const { link, href, group } = origin
  if (view.contains(link) && link.getAttribute('href') === href && link.getClientRects().length) return link
  // Virtual grids and the watchlist can recreate cards. Search only the
  // original collection; never jump to an unrelated copy elsewhere on Home.
  if (!group || !view.contains(group)) return null
  for (const candidate of group.querySelectorAll('a[href]')) {
    if (candidate instanceof HTMLAnchorElement && candidate.getAttribute('href') === href && candidate.getClientRects().length) return candidate
  }
  return null
}

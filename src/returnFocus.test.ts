import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureReturnLink, navigateInPlace, resolveReturnLink, type ReturnLink } from './returnFocus.js'

const href = '#/movie/101'
function setup() {
  document.body.innerHTML = `<main><a id="hero" href="${href}">Hero</a>
    <div class="row-content"><a href="${href}">Shelf</a></div>
    <div class="results-grid"><a href="${href}">Search</a></div></main>`
  const view = document.querySelector('main')!
  const [hero, shelf, search] = Array.from(view.querySelectorAll('a')) as [HTMLAnchorElement, HTMLAnchorElement, HTMLAnchorElement]
  function activate(link: HTMLAnchorElement): ReturnLink | null {
    let captured: ReturnLink | null = null
    link.addEventListener('click', event => navigateInPlace(event, () => {
      captured = captureReturnLink(view, href)
    }), { once: true })
    link.click()
    return captured
  }
  return { view, hero, shelf, search, activate }
}

describe('detail return focus', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList)
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('uses the activated title even if focus remained on another copy', () => {
    const { view, hero, shelf, activate } = setup()
    hero.focus()
    expect(resolveReturnLink(activate(shelf), view)).toBe(shelf)
    expect(captureReturnLink(view, '#/movie/999')).toBeNull()
  })

  it('resolves a rebuilt result only inside the original collection', () => {
    const { view, search, activate } = setup()
    const captured = activate(search)
    const replacement = search.cloneNode(true) as HTMLAnchorElement
    search.replaceWith(replacement)
    expect(resolveReturnLink(captured, view)).toBe(replacement)
    replacement.remove()
    expect(resolveReturnLink(captured, view)).toBeNull()
  })

  it('does not steal focus from a missing, changed or hidden hero title', () => {
    const { view, hero, activate } = setup()
    const captured = activate(hero)
    hero.href = '#/movie/999'
    expect(resolveReturnLink(captured, view)).toBeNull()
    hero.href = href
    vi.spyOn(hero, 'getClientRects').mockReturnValue({ length: 0 } as DOMRectList)
    expect(resolveReturnLink(captured, view)).toBeNull()
  })

  it('does not intercept modified clicks or record an off-view link', () => {
    const { view, shelf } = setup()
    const action = vi.fn()
    shelf.onauxclick = event => navigateInPlace(event, action)
    const event = new MouseEvent('auxclick', { button: 1, cancelable: true })
    shelf.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(action).not.toHaveBeenCalled()
    const other = document.createElement('a')
    other.href = href
    document.body.append(other)
    other.focus()
    expect(captureReturnLink(view, href)).toBeNull()
  })
})

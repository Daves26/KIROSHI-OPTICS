// Window-based virtualization for the responsive results grids.
export class VirtualScroller<T> {
  private items: T[]
  private readonly container: HTMLElement
  private readonly renderCard: (item: T) => HTMLElement
  private readonly grid = document.createElement('div')
  private readonly top = document.createElement('div')
  private readonly bottom = document.createElement('div')
  private readonly resizeObserver: ResizeObserver
  private frame = 0
  private rowHeight = 360
  private columns = 1
  private gap = 24
  private readonly originalRowGap: string
  private start = 0
  private end = 0

  constructor(container: HTMLElement, items: T[], renderCard: (item: T) => HTMLElement) {
    this.container = container
    this.items = items
    this.renderCard = renderCard
    this.originalRowGap = container.style.rowGap
    this.gap = parseFloat(getComputedStyle(container).rowGap) || 0
    // The outer grid contains only the two spacers and the inner grid.
    container.style.rowGap = '0px'
    this.grid.style.gridColumn = '1 / -1'
    this.grid.style.display = 'grid'
    this.top.style.gridColumn = '1 / -1'
    this.bottom.style.gridColumn = '1 / -1'
    container.replaceChildren(this.top, this.grid, this.bottom)
    let observedWidth = container.clientWidth
    this.resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth !== observedWidth) {
        observedWidth = container.clientWidth
        this.measure()
      }
    })
    this.resizeObserver.observe(container)
    window.addEventListener('scroll', this.schedule, { passive: true })
    window.addEventListener('resize', this.measure)
    this.measure()
  }

  private measure = (): void => {
    const styles = getComputedStyle(this.container)
    this.columns = Math.max(1, styles.gridTemplateColumns.split(' ').filter(Boolean).length)
    const width = parseFloat(styles.gridTemplateColumns) || this.container.clientWidth / this.columns
    // Posters have a 2:3 aspect ratio; allow space for the metadata below.
    const rowHeight = width * 1.5 + (window.innerWidth < 640 ? 55 : 105) + this.gap
    if (rowHeight !== this.rowHeight) {
      this.rowHeight = rowHeight
      for (const card of this.grid.children) {
        (card as HTMLElement).style.minHeight = `${rowHeight - this.gap}px`
      }
    }
    this.grid.style.gridTemplateColumns = styles.gridTemplateColumns
    this.grid.style.gap = `${this.gap}px ${styles.columnGap}`
    this.render()
  }

  private schedule = (): void => {
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.render()
    })
  }

  private buildCards(start: number, end: number): HTMLElement[] {
    return this.items.slice(start, end).map(item => {
      const card = this.renderCard(item)
      card.style.minHeight = `${this.rowHeight - this.gap}px`
      return card
    })
  }

  render(): void {
    const offset = this.container.getBoundingClientRect().top
    const rows = Math.ceil(this.items.length / this.columns)
    const firstRow = Math.min(rows, Math.max(0, Math.floor((-offset - window.innerHeight) / this.rowHeight)))
    const lastRow = Math.max(firstRow, Math.min(rows, Math.ceil((-offset + window.innerHeight * 2) / this.rowHeight)))
    const start = Math.min(this.items.length, firstRow * this.columns)
    const end = Math.min(this.items.length, lastRow * this.columns)
    if (start !== this.start || end !== this.end) {
      if (start >= this.end || end <= this.start) {
        this.grid.replaceChildren(...this.buildCards(start, end))
      } else {
        // Keep overlapping cards mounted, including their images and focused links.
        if (start < this.start) this.grid.prepend(...this.buildCards(start, this.start))
        if (end > this.end) this.grid.append(...this.buildCards(this.end, end))
        for (let i = this.start; i < start; i++) this.grid.firstElementChild!.remove()
        for (let i = this.end; i > end; i--) this.grid.lastElementChild!.remove()
      }
      this.start = start
      this.end = end
    }
    this.top.style.height = `${firstRow * this.rowHeight}px`
    this.bottom.style.height = `${(rows - lastRow) * this.rowHeight}px`
  }

  updateItems(items: T[]): void {
    this.items = items
    this.start = this.end = -1
    this.render()
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.container.style.rowGap = this.originalRowGap
    window.removeEventListener('scroll', this.schedule)
    window.removeEventListener('resize', this.measure)
  }
}

export function createSearchVirtualScroller<T>(
  container: HTMLElement,
  items: T[],
  buildCardFn: (item: T, enablePrefetch: boolean) => HTMLElement
): VirtualScroller<T> {
  return new VirtualScroller(container, items, item => buildCardFn(item, true))
}

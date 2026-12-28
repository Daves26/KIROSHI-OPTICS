// Window-based virtualization for the responsive results grids.
export class VirtualScroller<T> {
  private readonly items: T[]
  private readonly container: HTMLElement
  private readonly renderCard: (item: T) => HTMLElement
  private readonly grid = document.createElement('div')
  private readonly top = document.createElement('div')
  private readonly bottom = document.createElement('div')
  private readonly resizeObserver: ResizeObserver
  private measureFrame = 0
  private sample?: Element
  private frame = 0
  private rowHeight = 360
  private columns = 1
  private gap = 0
  private readonly originalRowGap: string
  private start = 0
  private end = 0

  constructor(container: HTMLElement, items: T[], renderCard: (item: T) => HTMLElement) {
    this.container = container
    this.items = items
    this.renderCard = renderCard
    this.originalRowGap = container.style.rowGap
    // The outer grid contains only the two spacers and the inner grid.
    container.style.rowGap = '0px'
    this.grid.style.gridColumn = '1 / -1'
    this.grid.style.display = 'grid'
    this.grid.setAttribute('role', 'list')
    this.grid.addEventListener('focusout', this.schedule)
    this.top.style.gridColumn = '1 / -1'
    this.bottom.style.gridColumn = '1 / -1'
    container.replaceChildren(this.top, this.grid, this.bottom)
    let observedWidth = container.clientWidth
    this.resizeObserver = new ResizeObserver(entries => {
      if (container.clientWidth !== observedWidth || entries.some(e => e.target === this.sample)) {
        observedWidth = container.clientWidth
        if (!this.measureFrame) this.measureFrame = requestAnimationFrame(() => {
          this.measureFrame = 0
          this.measure()
        })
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
    const css = (name: string) => parseFloat(styles.getPropertyValue?.(name) || '')
    this.gap = css('--row-gap') || parseFloat(styles.rowGap) || 0
    const measured = this.sample?.getBoundingClientRect().height
    const rowHeight = (measured || width * 1.5 + (css('--info-height') || 105)) + this.gap
    if (rowHeight !== this.rowHeight) {
      this.rowHeight = rowHeight
      for (const item of this.grid.children) {
        const row = item as HTMLElement
        row.style.minHeight = `${rowHeight - this.gap}px`
        const card = row.firstElementChild as HTMLElement | null
        if (card) card.style.minHeight = `${rowHeight - this.gap}px`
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
    return this.items.slice(start, end).map((item, index) => {
      const card = this.renderCard(item)
      const itemEl = document.createElement('div')
      itemEl.setAttribute('role', 'listitem')
      itemEl.setAttribute('aria-posinset', String(start + index + 1))
      itemEl.setAttribute('aria-setsize', String(this.items.length))
      itemEl.style.minHeight = `${this.rowHeight - this.gap}px`
      card.style.minHeight = `${this.rowHeight - this.gap}px`
      itemEl.append(card)
      return itemEl
    })
  }

  render(): void {
    const offset = this.container.getBoundingClientRect().top
    const rows = Math.ceil(this.items.length / this.columns)
    let firstRow = Math.min(rows, Math.max(0, Math.floor((-offset - window.innerHeight) / this.rowHeight)))
    let lastRow = Math.max(firstRow, Math.min(rows, Math.ceil((-offset + window.innerHeight * 2) / this.rowHeight)))
    const focused = document.activeElement?.closest('[aria-posinset]')
    if (focused && this.grid.contains(focused)) {
      const row = Math.floor((Number(focused.getAttribute('aria-posinset')) - 1) / this.columns)
      firstRow = Math.min(firstRow, row)
      lastRow = Math.max(lastRow, row + 1)
    }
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
    const sample = this.grid.querySelector('.card-open') ?? undefined
    if (sample !== this.sample) {
      if (this.sample) this.resizeObserver.unobserve?.(this.sample)
      this.sample = sample
      if (sample) this.resizeObserver.observe(sample)
    }
    for (const card of this.grid.children) {
      if (card.getAttribute('aria-setsize') !== String(this.items.length))
        card.setAttribute('aria-setsize', String(this.items.length))
    }
    this.top.style.height = `${firstRow * this.rowHeight}px`
    this.bottom.style.height = `${(rows - lastRow) * this.rowHeight}px`
  }

  destroy(): void {
    this.grid.removeEventListener('focusout', this.schedule)
    cancelAnimationFrame(this.measureFrame)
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
  buildCardFn: (item: T) => HTMLElement
): VirtualScroller<T> {
  return new VirtualScroller(container, items, buildCardFn)
}

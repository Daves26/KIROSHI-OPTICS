import { fetchCategoryPage, getCategory } from '../categories.js'
import { IMG_BASE, limitedNetwork } from '../constants.js'
import type { TmdbMedia } from '../types.js'
import { actions } from './context.js'
import { bindSave, icon, navigateInPlace } from './ui.js'
import { escHtml } from './utils.js'

const ROTATION_MS = 8000
const MAX_SLIDES = 8
const MAX_BACKDROP_ATTEMPTS = MAX_SLIDES + 4
const BACKDROP_TIMEOUT_MS = 8000
const LAST_FEATURE = 'kiroshi_last_feature'
const genres: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
  99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
  27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi',
  53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action & Adventure',
  10762: 'Kids', 10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10768: 'War & Politics',
}

type Feature = TmdbMedia & { media_type: 'movie' | 'tv'; title: string; backdrop_path: string }

async function candidates(category: 'top-movies' | 'top-series', previous: string | null): Promise<Feature[]> {
  const { items } = await fetchCategoryPage(getCategory(category)!, 1)
  const unique = new Map<number, Feature>()
  for (const item of items) {
    const type = item.media_type
    if (type !== 'movie' && type !== 'tv') continue
    const title = item.title || item.name
    if (!title || !item.backdrop_path || item.adult) continue
    unique.set(item.id, { ...item, title, media_type: type, backdrop_path: item.backdrop_path })
  }
  const pool = Array.from(unique.values())
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  const first = pool[0]
  if (first && pool.length > 1 && previous === first.media_type + ':' + first.id) pool.push(pool.shift()!)
  return pool
}

function readLastFeature(): string | null {
  try { return sessionStorage.getItem(LAST_FEATURE) } catch { return null }
}

function beginCatalog(previous: string | null) {
  return {
    movies: candidates('top-movies', previous).catch(() => [] as Feature[]),
    series: candidates('top-series', previous).catch(() => [] as Feature[]),
  }
}

function preloadBackdrop(url: string): void {
  for (const link of document.head.querySelectorAll('link[rel="preload"]')) {
    if (link.getAttribute('href') === url) return
  }
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.href = url
  link.crossOrigin = 'anonymous'
  link.fetchPriority = 'high'
  document.head.append(link)
}

async function loadBackdrop(data: Feature, first: boolean, timeoutMs: number): Promise<HTMLImageElement | null> {
  const image = new Image(1280, 720)
  image.alt = ''
  image.crossOrigin = 'anonymous'
  image.loading = 'eager'
  image.decoding = 'async'
  image.fetchPriority = first ? 'high' : 'low'
  const size = limitedNetwork() || window.innerWidth * window.devicePixelRatio <= 780 ? 'w780' : 'w1280'
  const url = `${IMG_BASE}/${size}${data.backdrop_path}`
  if (first) preloadBackdrop(url)
  image.src = url
  let timer: number | undefined
  try {
    const loaded = await Promise.race([
      image.decode().then(() => image),
      new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), Math.ceil(timeoutMs)) }),
    ])
    if (!loaded) image.removeAttribute('src')
    return loaded
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

export function initHero(hero: HTMLElement): void {
  const limited = limitedNetwork()
  // Kick off the featured catalogs before carousel chrome so the LCP backdrop
  // URL is known as soon as TMDB responds.
  let catalogs: ReturnType<typeof beginCatalog> | null = beginCatalog(readLastFeature())
  let refill: (() => void) | undefined
  const art = hero.querySelector<HTMLElement>('.hero-art')!
  const info = hero.querySelector<HTMLElement>('#heroInfo')!
  const buttons = hero.querySelector<HTMLElement>('.actions')!
  const link = hero.querySelector<HTMLAnchorElement>('#heroDetails')!
  const save = hero.querySelector<HTMLButtonElement>('#heroSave')!
  const nav = hero.querySelector<HTMLElement>('.hero-nav')!
  const previous = hero.querySelector<HTMLButtonElement>('#heroPrev')!
  const next = hero.querySelector<HTMLButtonElement>('#heroNext')!
  const slides: { data: Feature; image: HTMLImageElement }[] = []
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let current = 0
  let visible = false
  let hovering = false
  let touch: { x: number; y: number } | undefined
  const counter = document.createElement('span')
  counter.className = 'slide-count'
  hero.querySelector('.eyebrow')?.append(counter)
  function countSlides() { counter.textContent = slides.length > 1 ? '' + (current + 1) + ' / ' + slides.length : '' }
  let paused = false
  try { paused = localStorage.getItem('kiroshi_pause') === 'yes' } catch {}
  const pause = document.createElement('button')
  pause.type = 'button'
  pause.id = 'heroPause'
  function paintPause() {
    pause.hidden = motion.matches
    pause.setAttribute('aria-label', paused ? 'Resume rotation' : 'Pause rotation')
    pause.innerHTML = paused ? icon('play') : '<svg aria-hidden="true" viewBox="0 0 24 24"><path stroke="currentColor" stroke-width="4" d="M8 5v14M16 5v14"/></svg>'
  }
  pause.onclick = () => {
    paused = !paused
    try { localStorage.setItem('kiroshi_pause', paused ? 'yes' : 'no') } catch {}
    paintPause()
    schedule()
  }
  nav.insertBefore(pause, next)
  paintPause()
  motion.addEventListener('change', paintPause)
  let timer: number | undefined

  function canRotate(): boolean {
    return !touch && !paused && !motion.matches && !document.hidden && visible && slides.length > 1 &&
      !hovering && !hero.contains(document.activeElement)
  }

  function schedule(): void {
    window.clearTimeout(timer)
    const automatic = canRotate()
    const live = automatic ? 'off' : 'polite'
    if (info.getAttribute('aria-live') !== live) info.setAttribute('aria-live', live)
    if (automatic) timer = window.setTimeout(() => {
      if (canRotate()) select(current + 1)
      else schedule()
    }, ROTATION_MS)
  }

  function fitTitle() {
    const heading = info.querySelector<HTMLElement>('h1')
    if (!heading || !heading.clientWidth) return
    heading.classList.remove('long')
    heading.style.minHeight = ''
    const baseline = parseFloat(getComputedStyle(heading).lineHeight) * 2
    if (heading.scrollHeight > baseline + 1) heading.classList.add('long')
    heading.style.minHeight = Math.ceil(baseline) + 'px'
  }
  window.addEventListener('resize', fitTitle)
  document.fonts?.ready.then(fitTitle)

  function select(index: number): void {
    current = (index + slides.length) % slides.length
    const { data, image } = slides[current]!
    for (const slide of slides) slide.image.classList.toggle('selected', slide.image === image)
    caption(data)
    if (current === slides.length - 1) refill?.()
  }

  function caption(data: Feature) {
    const { title, media_type: type, id } = data
    const genre = data.genre_ids?.map(key => genres[key]).find(Boolean)
    const year = (data.release_date || data.first_air_date)?.slice(0, 4)
    const facts = [year, type === 'tv' ? 'Series' : 'Movie', genre]
      .filter(Boolean).map(value => `<span>${escHtml(value)}</span>`)
    if (data.vote_average) facts.push(`<span class="score">${icon('star')}${data.vote_average.toFixed(1)}</span>`)

    info.innerHTML = `<div class="hero-caption">
      <h1 class="hero-title">${escHtml(title)}</h1>
      <div class="hero-facts">${facts.join('')}</div>
    </div>`
    countSlides()
    link.setAttribute('aria-label', 'View details · ' + title)
    link.href = `#/${type}/${id}`
    link.onclick = event => navigateInPlace(event, () => actions.onOpenDetail(id, type))
    fitTitle()
    bindSave(save, { id, title, media_type: type, poster_path: data.poster_path, year, vote_average: data.vote_average })
    buttons.hidden = false
    hero.setAttribute('aria-busy', 'false')
    try { sessionStorage.setItem(LAST_FEATURE, `${type}:${id}`) } catch { /* Storage is optional. */ }
    schedule()
  }

  hero.addEventListener('touchstart', event => {
    const first = event.touches[0]
    if (first && event.touches.length === 1) touch = { x: first.clientX, y: first.clientY }
    else touch = undefined
    schedule()
  }, { passive: true })
  hero.addEventListener('touchend', event => {
    const end = event.changedTouches[0]
    const start = touch
    touch = undefined
    if (start && end && slides.length > 1 && Math.abs(end.clientX - start.x) > Math.max(50, Math.abs(end.clientY - start.y) * 1.5))
      select(current + (end.clientX < start.x ? 1 : -1))
    schedule()
  }, { passive: true })
  hero.addEventListener('touchcancel', () => { touch = undefined; schedule() })
  previous.onclick = () => select(current - 1)
  next.onclick = () => select(current + 1)

  const observer = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1]!.isIntersecting
    if (visible) fitTitle()
    schedule()
  })
  observer.observe(hero)
  document.addEventListener('visibilitychange', schedule)
  motion.addEventListener('change', schedule)
  hero.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return
    hovering = true
    schedule()
  })
  hero.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse') return
    hovering = false
    schedule()
  })
  hero.addEventListener('focusin', schedule)
  hero.addEventListener('focusout', () => {
    // Wait until activeElement reflects the new focus destination.
    queueMicrotask(schedule)
  })

  async function start(): Promise<void> {
    const lastFeature = readLastFeature()
    const pending = catalogs ?? beginCatalog(lastFeature)
    catalogs = null
    let movies: Feature[] = [], series: Feature[] = []
    const filmList = pending.movies.then(items => movies = items)
    const showList = pending.series.then(items => series = items)
    let pendingCatalog = true
    const both = Promise.all([filmList, showList]).then(() => { pendingCatalog = false })
    let preferSeries = lastFeature ? lastFeature.startsWith('movie:') : Math.random() < .5

    // Start decoding as soon as either catalog can supply a candidate, even
    // if the browser does not expose its connection speed. If both are ready
    // together, keep the normal movie/series preference.
    const firstPool = await Promise.race([filmList, showList])
    if (!movies.length && !series.length) await both
    if (limited && firstPool.length) preferSeries = firstPool[0]!.media_type === 'tv'
    let preview: Feature | undefined

    let slots = MAX_SLIDES
    let next = 0
    const readyOrder: number[] = []
    let startupDeadline = performance.now() + BACKDROP_TIMEOUT_MS

    // Two lanes keep a slow picture from blocking the rest of the carousel.
    // Reserve a slot before starting work so we don't overfetch the last slide.
    async function fill(): Promise<void> {
      while (slots && next < MAX_BACKDROP_ATTEMPTS) {
        if (!movies.length && !series.length) {
          if (!pendingCatalog) return
          await both
          // A late catalog gets its own opportunity after an empty/failed
          // first one. Waiting for metadata is not an image decode timeout.
          if (!slides.length) startupDeadline = performance.now() + BACKDROP_TIMEOUT_MS
          continue
        }
        const timeout = slides.length ? BACKDROP_TIMEOUT_MS : startupDeadline - performance.now()
        if (timeout <= 0) {
          if (!pendingCatalog) return
          // Don't spend the sibling's fresh budget retrying the stalled pool.
          movies.length = series.length = 0
          continue
        }
        const data = (preferSeries ? series.shift() ?? movies.shift() : movies.shift() ?? series.shift())!
        preferSeries = data.media_type === 'movie'
        const order = next++
        slots--
        if (order === 0 && limited) {
          preview = data
          caption(data)
        }
        const image = await loadBackdrop(data, order === 0, timeout)
        if (!image) {
          slots++
          continue
        }

        // Display the first decoded slide immediately. Place later arrivals
        // in candidate order without replacing the user's current selection.
        const selected = slides[current]
        const following = readyOrder.findIndex(index => index > order)
        const position = following < 0 ? slides.length : following
        readyOrder.splice(position, 0, order)
        slides.splice(position, 0, { data, image })
        art.insertBefore(image, slides[position + 1]?.image ?? null)
        if (!selected && data === preview) image.classList.add('selected')
        if (!selected && data !== preview) select(0)
        else {
          current = selected ? slides.indexOf(selected) : 0
          countSlides()
          if (slides.length === 2) {
            nav.hidden = false
            schedule()
          }
        }
        // On data saver keep the second request reserved for the other
        // catalog, rather than using that bandwidth to race two backdrops.
        if (limited && order === 0 && pendingCatalog) await both
        // Resume preloading at the edge of the ready slides.
        if (slides.length >= (limited ? 2 : 3)) {
          refill = () => { refill = undefined; void fill() }
          return
        }
      }
    }

    await Promise.all(limited ? [fill()] : [fill(), fill()])
    if (!slides.length && !preview) {
      hero.classList.add('unavailable')
      const retry = document.createElement('button')
      retry.className = 'glass retry-hero'
      retry.textContent = 'Retry featured titles'
      hero.after(retry)
      const reconnect = () => {
        retry.remove()
        window.removeEventListener('online', reconnect)
        hero.classList.remove('unavailable')
        hero.setAttribute('aria-busy', 'true')
        void start()
      }
      retry.onclick = reconnect
      window.addEventListener('online', reconnect, { once: true })
      hero.setAttribute('aria-busy', 'false')
    }
  }
  void start()
}

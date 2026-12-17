import { fetchCategoryPage, getCategory } from '../categories.js'
import { IMG_BASE } from '../constants.js'
import type { TmdbMedia } from '../types.js'
import { onOpenDetail } from './context.js'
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

async function candidates(category: 'top-movies' | 'top-series'): Promise<Feature[]> {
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
  return pool
}

async function loadBackdrop(data: Feature, first: boolean, timeoutMs: number): Promise<HTMLImageElement | null> {
  const image = new Image(1280, 720)
  image.alt = ''
  image.fetchPriority = first ? 'high' : 'low'
  const size = window.innerWidth * window.devicePixelRatio <= 780 ? 'w780' : 'w1280'
  image.src = `${IMG_BASE}/${size}${data.backdrop_path}`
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
  const art = hero.querySelector<HTMLElement>('.hero-art')!
  const info = hero.querySelector<HTMLElement>('#heroInfo')!
  const actions = hero.querySelector<HTMLElement>('.actions')!
  const link = hero.querySelector<HTMLAnchorElement>('#heroDetails')!
  const save = hero.querySelector<HTMLButtonElement>('#heroSave')!
  const nav = hero.querySelector<HTMLElement>('.hero-nav')!
  const rotate = hero.querySelector<HTMLButtonElement>('#heroRotate')!
  const playIcon = rotate.querySelector('[data-rotation-play]')!
  const pauseIcon = rotate.querySelector('[data-rotation-pause]')!
  const previous = hero.querySelector<HTMLButtonElement>('#heroPrev')!
  const next = hero.querySelector<HTMLButtonElement>('#heroNext')!
  const slides: { data: Feature; image: HTMLImageElement }[] = []
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let current = 0
  let visible = false
  let hovering = false
  let rotationRequested = !motion.matches
  let pointerRequest: boolean | undefined
  let timer: number | undefined

  function schedule(): void {
    window.clearTimeout(timer)
    const canRotate = !motion.matches && slides.length > 1
    rotate.hidden = !canRotate
    const label = rotationRequested ? 'Pause featured rotation' : 'Start featured rotation'
    rotate.setAttribute('aria-label', label)
    rotate.title = label
    pauseIcon.toggleAttribute('hidden', !rotationRequested)
    playIcon.toggleAttribute('hidden', rotationRequested)

    const automatic = rotationRequested && canRotate && !document.hidden && visible && !hovering
    const live = automatic ? 'off' : 'polite'
    if (info.getAttribute('aria-live') !== live) info.setAttribute('aria-live', live)
    if (automatic) timer = window.setTimeout(() => select(current + 1), ROTATION_MS)
  }

  function select(index: number): void {
    current = (index + slides.length) % slides.length
    const { data, image } = slides[current]!
    const { title, media_type: type, id } = data
    const genre = data.genre_ids?.map(key => genres[key]).find(Boolean)
    const year = (data.release_date || data.first_air_date)?.slice(0, 4)
    const facts = [year, type === 'tv' ? 'Series' : 'Movie', genre]
      .filter(Boolean).map(value => `<span>${escHtml(value)}</span>`)
    if (data.vote_average) facts.push(`<span class="score">${icon('star')}${data.vote_average.toFixed(1)}</span>`)

    for (const slide of slides) slide.image.classList.toggle('selected', slide.image === image)
    info.innerHTML = `<div class="hero-caption">
      <h1 class="hero-title${title.length > 24 ? ' long' : ''}">${escHtml(title)}</h1>
      <div class="hero-facts">${facts.join('')}</div>
    </div>`
    link.href = `#/${type}/${id}`
    link.onclick = event => navigateInPlace(event, () => onOpenDetail(id, type))
    bindSave(save, { id, title, media_type: type, poster_path: data.poster_path, year, vote_average: data.vote_average })
    actions.hidden = false
    hero.setAttribute('aria-busy', 'false')
    try { sessionStorage.setItem(LAST_FEATURE, `${type}:${id}`) } catch { /* Storage is optional. */ }
    schedule()
  }

  function selectManually(index: number): void {
    rotationRequested = false
    schedule()
    select(index)
  }

  previous.onclick = () => selectManually(current - 1)
  next.onclick = () => selectManually(current + 1)

  // A pointer press can move focus (pausing the carousel) before click. Honor
  // the action the button showed when the user pressed it.
  rotate.addEventListener('pointerdown', () => { pointerRequest = !rotationRequested })
  rotate.addEventListener('pointercancel', () => { pointerRequest = undefined })
  rotate.onclick = event => {
    rotationRequested = event.detail > 0 ? (pointerRequest ?? !rotationRequested) : !rotationRequested
    pointerRequest = undefined
    if (rotationRequested) hovering = false
    schedule()
  }

  const observer = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1]!.isIntersecting
    schedule()
  })
  observer.observe(hero)
  document.addEventListener('visibilitychange', schedule)
  motion.addEventListener('change', () => {
    const handOffFocus = motion.matches && document.activeElement === rotate
    if (motion.matches) rotationRequested = false
    schedule()
    if (handOffFocus) previous.focus({ preventScroll: true })
  })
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
  hero.addEventListener('focusin', () => {
    rotationRequested = false
    schedule()
  })

  async function start(): Promise<void> {
    const [movies, series] = await Promise.all([
      candidates('top-movies').catch(() => []),
      candidates('top-series').catch(() => []),
    ])
    let previous: string | null = null
    try { previous = sessionStorage.getItem(LAST_FEATURE) } catch { /* Shuffle without history. */ }
    let preferSeries = previous ? previous.startsWith('movie:') : Math.random() < .5
    for (const pool of [movies, series]) {
      const first = pool[0]
      if (first && pool.length > 1 && previous === `${first.media_type}:${first.id}`) pool.push(pool.shift()!)
    }

    let slots = MAX_SLIDES
    let next = 0
    const readyOrder: number[] = []
    const startupDeadline = performance.now() + BACKDROP_TIMEOUT_MS

    // Two lanes keep a slow picture from blocking the rest of the carousel.
    // Reserve a slot before starting work so we don't overfetch the last slide.
    async function fill(): Promise<void> {
      while (slots && next < MAX_BACKDROP_ATTEMPTS && (movies.length || series.length)) {
        const timeout = slides.length ? BACKDROP_TIMEOUT_MS : startupDeadline - performance.now()
        if (timeout <= 0) return
        const data = (preferSeries ? series.shift() ?? movies.shift() : movies.shift() ?? series.shift())!
        preferSeries = data.media_type === 'movie'
        const order = next++
        slots--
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
        if (!selected) select(0)
        else {
          current = slides.indexOf(selected)
          if (slides.length === 2) {
            nav.hidden = false
            schedule()
          }
        }
      }
    }

    await Promise.all([fill(), fill()])
    if (!slides.length) {
      hero.classList.add('unavailable')
      hero.setAttribute('aria-busy', 'false')
    }
  }
  void start()
}

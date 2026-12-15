import { fetchCategoryPage, getCategory } from '../categories.js'
import { IMG_BASE } from '../constants.js'
import type { TmdbMedia } from '../types.js'
import { onOpenDetail } from './context.js'
import { bindSave, icon, navigateInPlace } from './ui.js'
import { escHtml } from './utils.js'

const ROTATION_MS = 8000
const MAX_SLIDES = 8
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

async function loadBackdrop(data: Feature, first: boolean): Promise<HTMLImageElement> {
  const image = new Image(1280, 720)
  image.alt = ''
  image.fetchPriority = first ? 'high' : 'low'
  const size = window.innerWidth * window.devicePixelRatio <= 780 ? 'w780' : 'w1280'
  image.src = `${IMG_BASE}/${size}${data.backdrop_path}`
  await image.decode()
  return image
}

export function initHero(hero: HTMLElement): void {
  const art = hero.querySelector<HTMLElement>('.hero-art')!
  const info = hero.querySelector<HTMLElement>('#heroInfo')!
  const actions = hero.querySelector<HTMLElement>('.actions')!
  const link = hero.querySelector<HTMLAnchorElement>('#heroDetails')!
  const save = hero.querySelector<HTMLButtonElement>('#heroSave')!
  const nav = hero.querySelector<HTMLElement>('.hero-nav')!
  const slides: { data: Feature; image: HTMLImageElement }[] = []
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let current = 0
  let visible = false
  let hoveringActions = false
  let timer: number | undefined

  function schedule(): void {
    window.clearTimeout(timer)
    const automatic = !motion.matches && !document.hidden && visible && slides.length > 1 &&
      !hoveringActions && !actions.matches(':focus-within')
    info.setAttribute('aria-live', automatic ? 'off' : 'polite')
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

  hero.querySelector<HTMLButtonElement>('#heroPrev')!.onclick = () => select(current - 1)
  hero.querySelector<HTMLButtonElement>('#heroNext')!.onclick = () => select(current + 1)

  const observer = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1]!.isIntersecting
    schedule()
  })
  observer.observe(hero)
  document.addEventListener('visibilitychange', schedule)
  motion.addEventListener('change', schedule)
  actions.addEventListener('pointerenter', event => {
    hoveringActions = event.pointerType === 'mouse'
    schedule()
  })
  actions.addEventListener('pointerleave', () => {
    hoveringActions = false
    schedule()
  })
  actions.addEventListener('focusin', schedule)
  actions.addEventListener('focusout', () => queueMicrotask(schedule))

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

    // Fill a failed image's slot with another title of the same type when possible.
    while (slides.length < MAX_SLIDES && (movies.length || series.length)) {
      const data = (preferSeries ? series.shift() ?? movies.shift() : movies.shift() ?? series.shift())!
      const image = await loadBackdrop(data, !slides.length).catch(() => null)
      if (!image) continue
      preferSeries = data.media_type === 'movie'
      slides.push({ data, image })
      art.append(image)
      if (slides.length === 1) select(0)
      else if (slides.length === 2) {
        nav.hidden = false
        schedule()
      }
    }
    if (!slides.length) {
      hero.classList.add('unavailable')
      hero.setAttribute('aria-busy', 'false')
    }
  }
  void start()
}

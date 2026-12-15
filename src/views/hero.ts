import { tmdb } from '../api.js'
import { IMG_BASE } from '../constants.js'
import type { TmdbDetailResponse } from '../types.js'
import { onOpenDetail } from './context.js'
import { bindSave, icon, navigateInPlace } from './ui.js'
import { escHtml } from './utils.js'

// Editorial picks. Keep the focal point on the subject when cropping on phones.
const picks = [
  { id: 335984, focus: '12%', reflection: '#a059e2' },
  { id: 157336, focus: '82%', reflection: '#e2b8d4' },
  { id: 693134, focus: '48%', reflection: '#ffe0a1' },
]

async function loadFeature(pick: typeof picks[number], index: number) {
  const data = await tmdb<TmdbDetailResponse>(`/movie/${pick.id}`)
  if (!data.title || !data.backdrop_path) return null
  const image = new Image(1280, 720)
  image.alt = ''
  image.fetchPriority = index === 0 ? 'high' : 'low'
  image.style.setProperty('--focus', pick.focus)
  image.src = `${IMG_BASE}/w1280${data.backdrop_path}`
  await image.decode()
  return { data, image, pick }
}

export function initHero(hero: HTMLElement): void {
  const art = hero.querySelector<HTMLElement>('.hero-art')!
  const info = hero.querySelector<HTMLElement>('#heroInfo')!
  const actions = hero.querySelector<HTMLElement>('.actions')!
  const link = hero.querySelector<HTMLAnchorElement>('#heroDetails')!
  const save = hero.querySelector<HTMLButtonElement>('#heroSave')!
  const nav = hero.querySelector<HTMLElement>('.hero-nav')!
  const slides: NonNullable<Awaited<ReturnType<typeof loadFeature>>>[] = []
  let current = 0

  function select(index: number): void {
    current = (index + slides.length) % slides.length
    const { data, image, pick } = slides[current]!
    const title = data.title!
    const genre = data.genres?.find(g => g.id === 878) ? 'Sci-Fi' : data.genres?.[0]?.name
    const year = data.release_date?.slice(0, 4)
    const facts = [year, 'Movie', genre].filter(Boolean).map(value => `<span>${escHtml(value)}</span>`)
    if (data.vote_average) facts.push(`<span class="score">${icon('star')}${data.vote_average.toFixed(1)}</span>`)

    for (const slide of slides) slide.image.classList.toggle('selected', slide.image === image)
    info.innerHTML = `<div class="hero-caption">
      <h1 class="hero-title">${escHtml(title)}</h1><div class="hero-facts">${facts.join('')}</div>
    </div>`
    link.href = `#/movie/${data.id}`
    link.onclick = e => navigateInPlace(e, () => onOpenDetail(data.id, 'movie'))
    bindSave(save, { id: data.id, title, media_type: 'movie', poster_path: data.poster_path, year, vote_average: data.vote_average })
    nav.style.setProperty('--reflection', pick.reflection)
    actions.hidden = false
    hero.setAttribute('aria-busy', 'false')
  }

  hero.querySelector<HTMLButtonElement>('#heroPrev')!.onclick = () => select(current - 1)
  hero.querySelector<HTMLButtonElement>('#heroNext')!.onclick = () => select(current + 1)

  // Paint the first decoded image immediately. A failed pick never blocks the rest.
  async function start(): Promise<void> {
    for (const [index, pick] of picks.entries()) {
      const slide = await loadFeature(pick, index).catch(() => null)
      if (!slide) continue
      slides.push(slide)
      art.append(slide.image)
      if (slides.length === 1) select(0)
      else nav.hidden = false
    }
    if (!slides.length) {
      hero.classList.add('unavailable')
      hero.setAttribute('aria-busy', 'false')
    }
  }
  void start()
}

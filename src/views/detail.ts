import { showToast } from '../toast.js'
import { IMG_BASE, limitedNetwork } from '../constants.js'
import { tmdb } from '../api.js'
import { state, historyEntry } from '../state.js'
import type { TmdbDetailResponse, MediaItem, PendingTvResume, TmdbMedia, TmdbSearchResponse } from '../types.js'
import { escHtml } from './utils.js'
import { bindSave, detailSkeleton, icon } from './ui.js'
import { dom, actions } from './context.js'
import { buildResultCard } from './components.js'
import { buildShelf } from './home.js'
import { playMovie } from '../player.js'
import { setViewTitle, updateJsonLd } from '../router.js'

let detailRequest = 0

export function cancelDetailRequest(): void {
  detailRequest++
}

function startDetail(): number {
  const request = ++detailRequest
  state.currentSeason = null
  state.currentEpisodes = []
  state.currentEpIndex = null
  state.currentAnimeEpisodes = []
  state.currentAnimeEpIndex = null
  state._currentAnimeData = undefined
  state.seasonNumbers = []
  state._currentTitle = undefined
  state.pendingAnimeResume = null
  dom.detailContent.setAttribute('aria-busy', 'true')
  dom.detailContent.innerHTML = detailSkeleton
  actions.onShowView('detail')
  return request
}

function resumeAnime(title: string, episode: number) {
  actions.onOpenAnimeEpisodes(title)
  const index = state.currentAnimeEpisodes.findIndex(ep => ep.number === episode)
  if (index >= 0) actions.onOpenAnimeEpisode(index, title)
  else showToast('Saved episode unavailable. Choose another episode.', 'warning')
}

export async function openAnime(id: number): Promise<void> {
  const resume = state.pendingAnimeResume
  state.currentAnimeId = id
  state.currentSerieId = null
  state.currentSerieType = null
  const request = startDetail()
  try {
    const { getAnimeDetail } = await import('../anilist.js')
    if (request !== detailRequest) return
    const data = await getAnimeDetail(id)
    if (request !== detailRequest) return
    state._currentAnimeData = data
    state._currentAnimeTitle = data.title
    const item: MediaItem = {
      id, title: data.title, media_type: 'anime', poster_path: data.poster_path,
      year: data.year, rating: data.rating, overview: data.overview,
    }
    const { episodes, announcedEpisodes } = data
    const countLabel = announcedEpisodes && !episodes ? `${announcedEpisodes} planned`
      : announcedEpisodes && episodes < announcedEpisodes
      ? `${episodes} of ${announcedEpisodes} aired`
      : announcedEpisodes ? `${announcedEpisodes} episode${announcedEpisodes === 1 ? '' : 's'}`
      : episodes ? `${episodes} aired` : ''
    renderDetail(item, data.banner_path, [data.format, countLabel],
      data.genres, data.episodes > 0 ? () => actions.onOpenAnimeEpisodes(data.title) : undefined)
    if (data.studios.length) {
      const studios = document.createElement('p')
      studios.className = 'genres'
      studios.textContent = 'Studios · ' + data.studios.join(', ')
      dom.detailContent.querySelector('.movie-info')!.append(studios)
    }
    if (resume) {
      requestAnimationFrame(() => {
        if (request !== detailRequest) return
        resumeAnime(data.title, resume.episode)
      })
    }
  } catch {
    if (request === detailRequest) showDetailError(() => openAnime(id))
  }
}

export async function openDetail(id: number, type: 'movie' | 'tv', resume?: PendingTvResume | true): Promise<void> {
  state.currentSerieId = id
  state.currentSerieType = type
  state.currentAnimeId = null
  const request = startDetail()
  const path = `/${type}/${id}`
  try {
    const data = await tmdb<TmdbDetailResponse>(path)
    if (request !== detailRequest) return

    const title = data.title || data.name || 'Untitled'
    const seasons = (data.seasons ?? []).filter(s => s.season_number >= 0)
      .sort((a,b) => (a.season_number || Infinity) - (b.season_number || Infinity))
    state.seasonNumbers = seasons.map(s => s.season_number)
    const firstSeason = seasons[0]
    const total = data.number_of_episodes ?? seasons.reduce((sum, s) => sum + s.episode_count, 0)
    state._currentTitle = title
    const item: MediaItem = {
      id, title, media_type: type, poster_path: data.poster_path, overview: data.overview,
      year: (data.release_date || data.first_air_date)?.slice(0, 4), vote_average: data.vote_average,
    }
    const duration = type === 'tv' ? (total ? `${total} episodes` : '') : data.runtime ? `${data.runtime} min` : ''
    const play = type === 'movie' ? () => playMovie(id, title)
      : firstSeason ? () => actions.onOpenSeason(firstSeason.season_number, title) : undefined
    const backdrop = data.backdrop_path ? `${IMG_BASE}/${limitedNetwork() || innerWidth < 640 ? 'w780' : 'w1280'}${data.backdrop_path}` : null
    renderDetail(item, backdrop, [duration], data.genres?.map(g => g.name) ?? [], play)
    updateJsonLd(type, data)
    for (const specials of [false,true]) {
      const group = seasons.filter(s => (s.season_number === 0) === specials)
      if (!group.length) continue
      const section = document.createElement('section')
      const grid = buildShelf(section, specials ? 'Specials' : 'Seasons')
      grid.classList.add('seasons')
      for (const season of group) {
        const poster = season.poster_path || data.poster_path
        const number = season.season_number
        const card = document.createElement('button')
        card.className = 'season-card'
        const name = number === 0 ? 'Specials' : 'Season ' + number
        card.innerHTML = `<div class="result-poster">
          ${poster ? `<img crossorigin src="${IMG_BASE}/${limitedNetwork() ? 'w185' : 'w342'}${escHtml(poster)}" alt="" loading="lazy" width="342" height="513">` : icon('scan')}
          </div><span>${name}</span><small>${season.episode_count ?? '—'} episodes</small>`
        card.onclick = () => actions.onOpenSeason(number, title)
        grid.append(card)
      }
      dom.detailContent.append(section)
    }
    if (limitedNetwork() || resume) {
      // Don't fetch the cast and recommendations for hidden or offscreen details.
      const marker = document.createElement('div')
      dom.detailContent.append(marker)
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry?.isIntersecting || !marker.isConnected) return
        observer.disconnect()
        marker.remove()
        loadDetailExtras(path, type)
      }, { rootMargin: '100px' })
      observer.observe(marker)
    } else loadDetailExtras(path, type)
    if (type === 'movie' && resume === true) playMovie(id, title)
    if (type === 'tv' && resume && resume !== true) {
      requestAnimationFrame(() => {
        if (request === detailRequest) actions.onOpenSeason(resume.season, resume.title, resume.episode)
      })
    }
  } catch {
    if (request === detailRequest) showDetailError(() => openDetail(id, type, resume))
  }
}

function renderDetail(item: MediaItem, backdrop: string | null, meta: string[], genres: string[], play?: () => void): void {
  const content = dom.detailContent
  const { title, media_type: type, poster_path: path } = item
  const label = type === 'tv' ? 'Series' : type === 'anime' ? 'Anime' : 'Movie'
  const poster = path?.startsWith('/') ? `${IMG_BASE}/${limitedNetwork() ? 'w342' : 'w500'}${path}` : path
  const rating = item.rating || item.vote_average?.toFixed(1)
  state.currentPosterPath = path ?? null
  setViewTitle('detail', title)
  content.setAttribute('aria-busy', 'false')
  content.innerHTML = `
    <div class="movie-detail">
      ${backdrop ? `<img class="detail-art" fetchpriority="high" loading="eager" decoding="async" ${type === 'anime' ? '' : 'crossorigin'} src="${escHtml(backdrop)}" alt="" width="1280" height="720">` : ''}
      <div class="movie-poster">
        ${poster ? `<img ${path?.startsWith('/') ? 'crossorigin' : ''} src="${escHtml(poster)}" alt="" width="500" height="750" fetchpriority="high" loading="eager" decoding="async">` : icon('scan')}
      </div>
      <div class="movie-info">
        <p class="eyebrow">${icon('scan')}${label}</p>
        <h1 class="movie-title">${escHtml(title)}</h1>
        <div class="hero-facts">
          ${[item.year, ...meta].filter(Boolean).map(text => `<span>${escHtml(text)}</span>`).join('')}
          ${rating && rating !== '0.0' ? `<span class="score">${icon('star')}${escHtml(rating)}/10 · ${type === 'anime' ? 'AniList' : 'TMDB'}</span>` : ''}
        </div>
        ${genres.length ? `<p class="genres">${escHtml(genres.join(' · '))}</p>` : ''}
      </div>
      <div class="actions">
        ${play ? `<button class="glass primary" id="watch${label}Btn">
          ${icon('play')}${type === 'movie' ? 'Watch now' : type === 'anime' ? 'Browse episodes' : state.seasonNumbers?.[0] === 0 ? 'View specials' : 'View season ' + state.seasonNumbers?.[0]}
        </button>` : '<span>No episodes confirmed yet.</span>'}
        <button class="glass save" id="fav${label}Btn"></button>
      </div>
      ${item.overview ? `<p class="movie-overview">${escHtml(item.overview)}</p>` : ''}
    </div>`
  if (play) content.querySelector<HTMLButtonElement>('.primary')!.onclick = play
  bindSave(content.querySelector('.save')!, item)
  const saved = historyEntry(type === 'movie' ? String(item.id) : type + '-' + item.id)
  if (saved && play && (saved.episode || saved.currentTime)) {
    const resume = document.createElement('button')
    resume.className = 'glass primary'
    resume.textContent = type === 'movie' ? 'Resume movie' :
      'Resume ' + (type === 'tv' ? 'S' + saved.season + ' · ' : '') + 'E' + saved.episode
    resume.onclick = () => {
      if (type === 'movie') play()
      else if (type === 'tv') actions.onOpenSeason(saved.season ?? 1, title, saved.episode)
      else resumeAnime(title, saved.episode!)
    }
    const main = content.querySelector<HTMLButtonElement>('.primary')!
    if (type === 'movie') main.replaceWith(resume)
    else { main.classList.remove('primary'); main.before(resume) }
  }
}

function loadDetailExtras(path: string, type: 'tv' | 'movie'): void {
  // Keep the order stable even when recommendations arrive before the cast.
  const castSection = document.createElement('section')
  const similarSection = document.createElement('section')
  similarSection.hidden = true
  castSection.className = 'cast-loading skeleton'
  castSection.setAttribute('aria-hidden','true')
  dom.detailContent.append(castSection, similarSection)
  void tmdb<NonNullable<TmdbDetailResponse['credits']>>(`${path}/credits`).then(({ cast }) => {
    if (!cast?.length || !castSection.isConnected) return castSection.remove()
    castSection.removeAttribute('aria-hidden')
    castSection.className = 'cast-section'
    const grid = buildShelf(castSection, 'Cast')
    grid.classList.add('cast-grid')
    const cards = cast.map(c => {
      const initials = c.name.split(' ').slice(0, 2).map(word => word[0]).join('')
      return `<div class="cast-card">
        <div class="avatar" aria-hidden="true">${escHtml(initials)}
          ${c.profile_path ? `<img crossorigin src="${IMG_BASE}/w185${escHtml(c.profile_path)}" alt="" width="90" height="90" loading="lazy">` : ''}
        </div>
        <span class="cast-name">${escHtml(c.name)}</span>
        <span class="cast-role">${escHtml(c.character || '')}</span>
      </div>`
    })
    grid.innerHTML = cards.slice(0, 8).join('')
    if (cast.length > 8) {
      const more = document.createElement('button')
      more.className = 'row-more'
      more.textContent = 'All cast (' + cast.length + ')'
      more.onclick = () => {
        grid.insertAdjacentHTML('beforeend', cards.slice(8).join(''))
        more.remove()
        grid.classList.add('expanded-cast')
        grid.tabIndex = -1
        grid.focus()
      }
      castSection.querySelector('.row-header')!.append(more)
    }
  }).catch(() => castSection.remove())

  void tmdb<TmdbSearchResponse>(`${path}/similar`).then(({ results }) => {
    const items = results?.filter(item => item.poster_path || item.backdrop_path).slice(0, 12)
    if (!items?.length || !similarSection.isConnected) return
    const row = buildShelf(similarSection, 'More Like This')
    row.classList.add('similar-row')
    row.append(...items.map((item: TmdbMedia) => buildResultCard({ ...item, media_type: type })))
    similarSection.hidden = false
  }).catch(() => { /* Optional recommendations. */ })
}

function showDetailError(retry: () => void): void {
  const content = dom.detailContent
  content.setAttribute('aria-busy', 'false')
  content.innerHTML = '<div class="empty" role="status"><p>Could not load this title.</p><button class="glass">Try again</button></div>'
  content.querySelector('button')!.onclick = retry
}

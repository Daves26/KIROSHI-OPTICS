import { IMG_BASE } from '../constants.js'
import { tmdb } from '../api.js'
import { getAnimeDetail } from '../anilist.js'
import { state } from '../state.js'
import type { TmdbDetailResponse, MediaItem, PendingTvResume, TmdbMedia, TmdbSearchResponse } from '../types.js'
import { escHtml } from './utils.js'
import { bindSave, buildDetailSkeleton, icon } from './ui.js'
import { dom, onShowView, onOpenAnimeEpisodes, onOpenAnimeEpisode, onOpenSeason } from './context.js'
import { buildResultCard } from './components.js'
import { buildShelf } from './home.js'
import { playMovie } from '../player.js'
import { setDetailTitle, updateJsonLd } from '../router.js'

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
  state._totalSeasons = null
  state._currentTitle = undefined
  state.pendingAnimeResume = null
  dom.detailContent!.setAttribute('aria-busy', 'true')
  dom.detailContent!.replaceChildren(buildDetailSkeleton())
  onShowView('detail')
  return request
}

export async function openAnime(id: number): Promise<void> {
  const resume = state.pendingAnimeResume
  state.currentAnimeId = id
  state.currentSerieId = null
  state.currentSerieType = null
  const request = startDetail()
  try {
    const data = await getAnimeDetail(id)
    if (request !== detailRequest) return
    state._currentAnimeData = data
    state._currentAnimeTitle = data.title
    const item: MediaItem = {
      id, title: data.title, media_type: 'anime', poster_path: data.poster_path || data.posterUrl,
      year: data.year, rating: data.rating, overview: data.overview,
    }
    renderDetail(item, data.banner_path, [data.format, data.episodes ? `${data.episodes} episodes` : ''],
      [...data.genres, ...data.studios], data.episodes > 0 ? () => onOpenAnimeEpisodes(data.title) : undefined)
    if (resume) {
      requestAnimationFrame(() => {
        if (request !== detailRequest) return
        onOpenAnimeEpisodes(data.title)
        const index = state.currentAnimeEpisodes.findIndex(ep => ep.number === resume.episode)
        if (index !== -1) onOpenAnimeEpisode(index, data.title)
      })
    }
  } catch {
    if (request === detailRequest) showDetailError(() => openAnime(id))
  }
}

export async function openDetail(id: number, type: 'movie' | 'tv', resume?: PendingTvResume): Promise<void> {
  state.currentSerieId = id
  state.currentSerieType = type
  state.currentAnimeId = null
  const request = startDetail()
  const path = `/${type}/${id}`
  try {
    const data = await tmdb<TmdbDetailResponse>(path)
    if (request !== detailRequest) return

    const title = data.title || data.name || 'Untitled'
    const seasons = (data.seasons ?? []).filter(s => s.season_number > 0)
    const firstSeason = seasons[0]
    const total = data.number_of_episodes ?? seasons.reduce((sum, s) => sum + s.episode_count, 0)
    state._totalSeasons = data.number_of_seasons ?? seasons.length
    state._currentTitle = title
    const item: MediaItem = {
      id, title, media_type: type, poster_path: data.poster_path, overview: data.overview,
      year: (data.release_date || data.first_air_date)?.slice(0, 4), vote_average: data.vote_average,
    }
    const duration = type === 'tv' ? (total ? `${total} episodes` : '') : data.runtime ? `${data.runtime} min` : ''
    const play = type === 'movie' ? () => playMovie(id, title)
      : firstSeason ? () => onOpenSeason(firstSeason.season_number, title) : undefined
    const backdrop = data.backdrop_path ? `${IMG_BASE}/w1280${data.backdrop_path}` : null
    renderDetail(item, backdrop, [duration], data.genres?.map(g => g.name) ?? [], play)
    updateJsonLd(type, data)
    if (firstSeason) {
      const section = document.createElement('section')
      const grid = buildShelf(section, 'Seasons')
      grid.classList.add('seasons')
      for (const season of seasons) {
        const poster = season.poster_path || data.poster_path
        const number = season.season_number
        const card = document.createElement('button')
        card.className = 'season-card'
        card.setAttribute('aria-label', `Open season ${number}`)
        card.innerHTML = `<div class="result-poster">
          ${poster ? `<img src="${IMG_BASE}/w342${escHtml(poster)}" alt="" loading="lazy" width="342" height="513">` : icon('scan')}
          </div><span>Season ${number}</span>`
        card.onclick = () => onOpenSeason(number, title)
        grid.append(card)
      }
      dom.detailContent!.append(section)
    }
    loadDetailExtras(path, type)
    if (type === 'tv' && resume) {
      requestAnimationFrame(() => {
        if (request === detailRequest) onOpenSeason(resume.season, resume.title, resume.episode)
      })
    }
  } catch {
    if (request === detailRequest) showDetailError(() => openDetail(id, type))
  }
}

function renderDetail(item: MediaItem, backdrop: string | null, meta: string[], genres: string[], play?: () => void): void {
  const content = dom.detailContent!
  const { title, media_type: type, poster_path: path } = item
  const label = type === 'tv' ? 'Series' : type === 'anime' ? 'Anime' : 'Movie'
  const poster = path?.startsWith('/') ? `${IMG_BASE}/w500${path}` : path
  const rating = item.rating || item.vote_average?.toFixed(1)
  state.currentPosterPath = path ?? null
  setDetailTitle(title)
  content.setAttribute('aria-busy', 'false')
  content.innerHTML = `
    <div class="movie-detail">
      ${backdrop ? `<img class="detail-art" src="${escHtml(backdrop)}" alt="" width="1280" height="720">` : ''}
      <div class="movie-poster">
        ${poster ? `<img src="${escHtml(poster)}" alt="" width="500" height="750" fetchpriority="high">` : icon('scan')}
      </div>
      <div class="movie-info">
        <p class="eyebrow">${icon('scan')}${label}</p>
        <h1 class="movie-title">${escHtml(title)}</h1>
        <div class="hero-facts">
          ${[item.year, ...meta].filter(Boolean).map(text => `<span>${escHtml(text)}</span>`).join('')}
          ${rating && rating !== '0.0' ? `<span class="score">${icon('star')}${escHtml(rating)}</span>` : ''}
        </div>
        ${genres.length ? `<p class="genres">${escHtml(genres.join(' · '))}</p>` : ''}
      </div>
      <div class="actions">
        ${play ? `<button class="glass primary" id="watch${label}Btn">
          ${icon('play')}${type === 'movie' ? 'Watch now' : 'Browse episodes'}
        </button>` : ''}
        <button class="glass save" id="fav${label}Btn"></button>
      </div>
      ${item.overview ? `<p class="movie-overview">${escHtml(item.overview)}</p>` : ''}
    </div>`
  if (play) content.querySelector<HTMLButtonElement>('.primary')!.onclick = play
  bindSave(content.querySelector('.save')!, item)
}

function loadDetailExtras(path: string, type: 'tv' | 'movie'): void {
  // Keep the order stable even when recommendations arrive before the cast.
  const castSection = document.createElement('section')
  const similarSection = document.createElement('section')
  castSection.hidden = similarSection.hidden = true
  dom.detailContent!.append(castSection, similarSection)
  void tmdb<NonNullable<TmdbDetailResponse['credits']>>(`${path}/credits`).then(({ cast }) => {
    if (!cast?.length || !castSection.isConnected) return
    castSection.className = 'cast-section'
    const grid = buildShelf(castSection, 'Cast')
    grid.classList.add('cast-grid')
    grid.innerHTML = cast.slice(0, 8).map(c => {
      const initials = c.name.split(' ').slice(0, 2).map(word => word[0]).join('')
      return `<div class="cast-card">
        <div class="avatar" aria-hidden="true">${escHtml(initials)}
          ${c.profile_path ? `<img src="${IMG_BASE}/w185${escHtml(c.profile_path)}" alt="" width="90" height="90" loading="lazy">` : ''}
        </div>
        <span class="cast-name">${escHtml(c.name)}</span>
        <span class="cast-role">${escHtml(c.character || '')}</span>
      </div>`
    }).join('')
    castSection.hidden = false
  }).catch(() => { /* Optional cast. */ })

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
  const content = dom.detailContent!
  content.setAttribute('aria-busy', 'false')
  content.innerHTML = '<div class="empty" role="status"><p>Could not load this title.</p><button class="glass">Try again</button></div>'
  content.querySelector('button')!.onclick = retry
}

import { tmdb } from '../api.js'
import { state } from '../state.js'
import type { TmdbEpisode } from '../types.js'
import { buildEpisodeSkeleton } from './ui.js'
import { dom, onShowView } from './context.js'
import { buildEpisodeItem, buildAnimeEpisodeItem } from './components.js'
import { setEpisodesTitle } from '../router.js'
import { playEpisode } from '../player.js'

function showSeasonButtons(season?: number): void {
  document.getElementById('prevSeasonBtn')!.hidden = !season || season <= 1
  document.getElementById('nextSeasonBtn')!.hidden = !season || season >= (state._totalSeasons ?? 0)
  const back = document.getElementById('backToSeasons')
  if (back) {
    back.lastChild!.textContent = season ? 'Seasons' : 'Details'
    back.setAttribute('aria-label', season ? 'Back to seasons' : 'Back to details')
  }
}

function renderEpisodes(items: HTMLElement[]): void {
  const content = dom.episodesContent!
  content.setAttribute('aria-busy', 'false')
  content.replaceChildren(...items)
  if (!items.length) content.innerHTML = '<p class="empty">No episodes available yet.</p>'
}

export function openAnimeEpisodes(title: string): void {
  const data = state._currentAnimeData
  if (!data) return
  showSeasonButtons()
  dom.episodesTitle!.textContent = `${title} · All Episodes`
  setEpisodesTitle(title, 1)
  const now = Date.now() / 1000
  const future = new Set(data.airingSchedule.filter(s => s.airingAt > now).map(s => s.episode))
  state.currentAnimeEpisodes = Array.from({ length: data.episodes }, (_, i) => ({
    number: i + 1, name: `Episode ${i + 1}`,
  })).filter(ep => !future.has(ep.number))
  renderEpisodes(state.currentAnimeEpisodes.map((ep, idx) => buildAnimeEpisodeItem(ep, idx, data)))
  onShowView('episodes')
}

let seasonRequest = 0
let pendingEpisode: number | undefined

export function cancelSeasonResume(): void {
  pendingEpisode = undefined
}

export async function openSeason(seasonNum: number, serieName: string, autoPlayEpisode?: number): Promise<void> {
  const request = ++seasonRequest
  const seriesId = state.currentSerieId
  pendingEpisode = autoPlayEpisode
  state.currentSeason = seasonNum
  state.currentEpIndex = null
  state.currentEpisodes = []
  state._currentTitle = serieName
  dom.episodesTitle!.textContent = `${serieName} · Season ${seasonNum}`
  setEpisodesTitle(serieName, seasonNum)
  showSeasonButtons(seasonNum)
  const content = dom.episodesContent!
  content.setAttribute('aria-busy', 'true')
  content.replaceChildren(buildEpisodeSkeleton())
  onShowView('episodes')

  try {
    const data = await tmdb<{ episodes: TmdbEpisode[] }>(`/tv/${seriesId}/season/${seasonNum}`)
    if (request !== seasonRequest || state.currentSerieId !== seriesId || state.currentSeason !== seasonNum) return
    const episodes = data.episodes || []
    state.currentEpisodes = episodes
    renderEpisodes(episodes.map(buildEpisodeItem))

    if (pendingEpisode !== undefined) {
      const epIndex = episodes.findIndex(ep => ep.episode_number === pendingEpisode)
      cancelSeasonResume()
      if (epIndex !== -1) playEpisode(epIndex, serieName)
    }
  } catch {
    if (request !== seasonRequest || state.currentSerieId !== seriesId) return
    cancelSeasonResume()
    content.setAttribute('aria-busy', 'false')
    content.innerHTML = '<div class="empty">Could not load episodes. <button class="glass">Try again</button></div>'
    content.querySelector('button')!.onclick = () => openSeason(seasonNum, serieName)
  }
}

import { tmdb } from '../api.js'
import { state, historyEntry, getPlaybackPosition } from '../state.js'
import type { TmdbEpisode } from '../types.js'
import { episodeSkeleton } from './ui.js'
import { dom, actions } from './context.js'
import { buildEpisodeItem, buildAnimeEpisodeItem } from './components.js'
import { setViewTitle } from '../router.js'
import { playEpisode } from '../player.js'

function showSeasonButtons(season?: number): void {
  const numbers = state.seasonNumbers ?? []
  const index = numbers.indexOf(season ?? -1)
  document.getElementById('prevSeasonBtn')!.hidden = index <= 0
  document.getElementById('nextSeasonBtn')!.hidden = index < 0 || index === numbers.length - 1
  const picker = document.getElementById('seasonPicker')
  const select = document.querySelector<HTMLSelectElement>('#seasonSelect')
  if (picker && select) {
    picker.hidden = season == null || !numbers.length
    select.replaceChildren(...numbers.map(n => new Option(n === 0 ? 'Specials' : String(n), String(n))))
    select.value = String(season)
    select.onchange = () => void openSeason(Number(select.value), state._currentTitle ?? '')
  }
  const hint = document.getElementById('episodeHint')
  if (hint) hint.textContent = ''
  const form = document.querySelector<HTMLFormElement>('#episodeTools')
  if (form) { form.hidden = true; form.onsubmit = null }
  const back = document.getElementById('backToSeasons')
  if (back) {
    back.lastChild!.textContent = season != null ? 'Seasons' : 'Details'
    back.setAttribute('aria-label', season != null ? 'Back to seasons' : 'Back to details')
  }
}

export function refreshEpisodeProgress() {
  const content = dom.episodesContent
  const key = state.currentAnimeId ? 'anime-' + state.currentAnimeId : 'tv-' + state.currentSerieId
  const saved = historyEntry(key)?.episodePositions
  for (const button of content.querySelectorAll<HTMLElement>('[data-episode]')) {
    const position = getPlaybackPosition(saved?.[(state.currentSeason ?? 0) + ':' + button.dataset.episode] ?? {})
    const meta = button.querySelector('.ep-num')!
    meta.querySelector('.ep-progress')?.remove()
    if (!saved) continue
    const status = document.createElement('span')
    status.className = 'ep-progress'
    status.textContent = !position ? ' · Not started' : position.completed ? ' · Watched' : ' · In progress ' + Math.round(position.progress) + '%'
    meta.append(status)
  }
}

function descriptionsShown(): boolean {
  return !window.matchMedia('(max-width: 540px)').matches
}

function attachDescriptionExpander(row: HTMLElement, desc: HTMLElement): void {
  if (row.querySelector('.expand-description')) return
  const expand = document.createElement('button')
  expand.className = 'expand-description'
  expand.textContent = 'Full description'
  expand.setAttribute('aria-controls', desc.id)
  expand.setAttribute('aria-expanded', 'false')
  expand.onclick = () => {
    const open = desc.classList.toggle('expanded')
    expand.setAttribute('aria-expanded', String(open))
    expand.textContent = open ? 'Show less' : 'Full description'
  }
  row.append(expand)
}

function syncDescriptionExpanders(): void {
  const show = descriptionsShown()
  for (const row of dom.episodesContent.querySelectorAll<HTMLElement>('.episode-row')) {
    const desc = row.querySelector<HTMLElement>('.ep-desc')
    const expand = row.querySelector('.expand-description')
    if (!desc) continue
    if (show) attachDescriptionExpander(row, desc)
    else expand?.remove()
  }
}

let watchingDescriptionLayout = false
function watchDescriptionLayout(): void {
  if (watchingDescriptionLayout) return
  watchingDescriptionLayout = true
  window.matchMedia('(max-width: 540px)').addEventListener('change', syncDescriptionExpanders)
}

function renderEpisodes(numbers: number[], build: (idx: number) => HTMLButtonElement, notice = ''): void {
  const content = dom.episodesContent
  const form = document.querySelector<HTMLFormElement>('#episodeTools')
  const hint = document.getElementById('episodeHint')
  const field = document.querySelector<HTMLInputElement>('#episodeNumber')
  const size = 48
  let start = 0
  watchDescriptionLayout()
  function page(index: number) {
    start = Math.floor(index / size) * size
    content.replaceChildren()
    function pager(label: string, to: number) {
      const button = document.createElement('button')
      button.className = 'glass'
      button.textContent = label
      button.onclick = () => { page(to); content.querySelector<HTMLElement>('[data-episode]')?.focus() }
      content.append(button)
    }
    if (start > 0) pager('Previous episodes', start - size)
    numbers.slice(start, start + size).forEach((_, offset) => {
      const button = build(start + offset)
      const row = document.createElement('div')
      row.className = 'episode-row'
      row.append(button)
      const desc = button.querySelector<HTMLElement>('.ep-desc')
      if (desc && descriptionsShown()) attachDescriptionExpander(row, desc)
      content.append(row)
    })
    refreshEpisodeProgress()
    if (start + size < numbers.length) pager('More episodes', start + size)
  }
  function reveal(number: number) {
    const idx = numbers.indexOf(number)
    if (idx < 0) return null
    if (idx < start || idx >= start + size) page(idx)
    return content.querySelector<HTMLButtonElement>('[data-episode="' + number + '"]')
  }
  content.setAttribute('aria-busy', 'false')
  page(0)
  if (!numbers.length) content.innerHTML = '<p class="empty">No episodes available yet.</p>'
  if (hint) hint.textContent = notice
  if (form && field && hint) {
    form.hidden = !numbers.length && !notice
    field.value = ''
    form.onsubmit = event => {
      event.preventDefault()
      const target = reveal(field.valueAsNumber)
      hint.textContent = target ? notice : 'Episode unavailable. ' + notice
      target?.focus()
    }
  }
  revealCurrent = reveal
}

let revealCurrent: (number: number) => HTMLButtonElement | null = () => null
export function highlightEpisode(number: number) {
  const item = revealCurrent(number)
  dom.episodesContent?.querySelector('[aria-current]')?.removeAttribute('aria-current')
  item?.setAttribute('aria-current', 'true')
}

export function openAnimeEpisodes(title: string): void {
  const data = state._currentAnimeData
  if (!data) return
  showSeasonButtons()
  dom.episodesTitle.textContent = `${title} · All Episodes`
  setViewTitle('episodes', title + ' · Season 1')
  const now = Date.now() / 1000
  const future = new Set(data.airingSchedule.filter(s => s.airingAt > now).map(s => s.episode))
  state.currentAnimeEpisodes = Array.from({ length: data.episodes }, (_, i) => ({
    number: i + 1, name: `Episode ${i + 1}`,
  })).filter(ep => !future.has(ep.number))
  const next = data.airingSchedule.filter(s => s.airingAt > now).sort((a,b) => a.airingAt - b.airingAt)[0]
  renderEpisodes(state.currentAnimeEpisodes.map(ep => ep.number), idx => buildAnimeEpisodeItem(state.currentAnimeEpisodes[idx]!, idx, data),
    next ? 'Episode ' + next.episode + ' · ' + new Date(next.airingAt * 1000).toLocaleString() : '')
  actions.onShowView('episodes')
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
  dom.episodesTitle.textContent = `${serieName} · Season ${seasonNum}`
  setViewTitle('episodes', dom.episodesTitle.textContent)
  showSeasonButtons(seasonNum)
  const content = dom.episodesContent
  content.setAttribute('aria-busy', 'true')
  content.innerHTML = episodeSkeleton
  actions.onShowView('episodes')

  try {
    const data = await tmdb<{ episodes: TmdbEpisode[] }>(`/tv/${seriesId}/season/${seasonNum}`)
    if (request !== seasonRequest || state.currentSerieId !== seriesId || state.currentSeason !== seasonNum) return
    const today = new Date().toISOString().slice(0,10)
    const episodes = (data.episodes || []).filter(ep => !ep.air_date || ep.air_date <= today)
    const next = data.episodes?.find(ep => ep.air_date && ep.air_date > today)
    state.currentEpisodes = episodes
    renderEpisodes(episodes.map(ep => ep.episode_number), idx => buildEpisodeItem(episodes[idx]!, idx),
      next ? 'Upcoming · E' + next.episode_number + ' · ' + next.air_date : '')

    if (pendingEpisode !== undefined) {
      const epIndex = episodes.findIndex(ep => ep.episode_number === pendingEpisode)
      cancelSeasonResume()
      if (epIndex !== -1) playEpisode(epIndex, serieName)
      else {
        const note = document.createElement('p')
        note.setAttribute('role', 'status')
        note.textContent = 'Saved episode unavailable. Choose another episode.'
        content.prepend(note)
      }
    }
  } catch {
    if (request !== seasonRequest || state.currentSerieId !== seriesId) return
    cancelSeasonResume()
    content.setAttribute('aria-busy', 'false')
    content.innerHTML = '<div class="empty">Could not load episodes. <button class="glass">Try again</button></div>'
    content.querySelector('button')!.onclick = () => openSeason(seasonNum, serieName, autoPlayEpisode)
  }
}

import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { initViewContext } from './context.js'
import { renderFavorites } from './favorites.js'
import { bindSave } from './ui.js'
import { LS_FAVS_KEY } from '../constants.js'

const film = { id: 7, title: 'Signal', media_type: 'movie' as const }
const series = { id: 9, title: 'Orbit', media_type: 'tv' as const }
const read = () => localStorage.getItem(LS_FAVS_KEY)
const cardCount = () => document.querySelectorAll('#favsGrid .card-open').length

function save(item = film) {
  const button = document.createElement('button')
  bindSave(button, item)
  document.body.append(button)
  return button
}

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  document.body.innerHTML = '<input id="listQuery"><select id="listOrder"><option value="date">Date</option><option value="title">Title</option></select><p id="listCount"></p><div id="favsGrid"></div>'
  initViewContext({ favsGrid: document.getElementById('favsGrid')! } as never, {} as never)
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren() })

it('hides Find and Sort until at least one title is saved', () => {
  document.body.innerHTML = `<section id="favsView"><div class="tools">
    <input id="listQuery"><select id="listOrder"><option value="date">Date</option><option value="title">Title</option></select>
    <p id="listCount"></p></div><div id="favsGrid"></div></section>`
  initViewContext({ favsGrid: document.getElementById('favsGrid')! } as never, {} as never)
  renderFavorites()
  expect(document.querySelector<HTMLElement>('#favsView .tools')?.hidden).toBe(true)
  localStorage.setItem(LS_FAVS_KEY, JSON.stringify({ 'tmdb:movie:7': film }))
  renderFavorites()
  expect(document.querySelector<HTMLElement>('#favsView .tools')?.hidden).toBe(false)
  expect(cardCount()).toBe(1)
})

it('does not replace existing titles when Save cannot read storage', () => {
  const raw = JSON.stringify({ 'tmdb:tv:9': series })
  localStorage.setItem(LS_FAVS_KEY, raw)
  const button = save()
  vi.spyOn(localStorage, 'getItem').mockImplementationOnce(() => { throw Error('read unavailable') })
  button.click()
  expect(read()).toBe(raw)
  expect(button.getAttribute('aria-pressed')).toBe('false')
})

it('renders intact legacy titles even when storage is full', () => {
  const raw = JSON.stringify({ 7: film })
  localStorage.setItem(LS_FAVS_KEY, raw)
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw Error('quota') })
  renderFavorites()
  expect(cardCount()).toBe(1)
  expect(document.querySelector('.card-open')?.getAttribute('href')).toBe('#/movie/7')
  expect(read()).toBe(raw)
})

it('keeps usable cards and damaged entries intact while filtering and adding', () => {
  const damaged = { id: 8, media_type: 'tv', title: null }
  const odd = { ...series, poster_path: 12, vote_average: 'not numeric' }
  localStorage.setItem(LS_FAVS_KEY, JSON.stringify({ damaged, 'tmdb:tv:9': odd }))
  renderFavorites()
  expect(cardCount()).toBe(1)
  expect(document.querySelector('#listCount')?.textContent).toMatch(/1.*unreadable/i)
  const query = document.querySelector<HTMLInputElement>('#listQuery')!
  query.value = 'orbi'; query.dispatchEvent(new Event('input'))
  expect(document.querySelector('.card-open')?.getAttribute('href')).toBe('#/tv/9')
  save().click()
  expect(JSON.parse(read()!)).toMatchObject({ damaged, 'tmdb:tv:9': odd, 'tmdb:movie:7': film })
})

it.each(['{', 'null', '[]', ''])('does not overwrite an unreadable document (%j) when saving', raw => {
  localStorage.setItem(LS_FAVS_KEY, raw)
  renderFavorites()
  expect(document.querySelector('#favsGrid')?.textContent).not.toContain('Your watchlist is empty')
  save().click()
  expect(read()).toBe(raw)
})

it('can retry the watchlist when a previously denied read succeeds', () => {
  localStorage.setItem(LS_FAVS_KEY, JSON.stringify({ 'tmdb:movie:7': film }))
  vi.spyOn(localStorage, 'getItem').mockImplementationOnce(() => { throw Error('unavailable') })
  renderFavorites()
  expect(document.querySelector('#favsGrid')?.textContent).toMatch(/retry/i)
  document.querySelector<HTMLButtonElement>('#favsGrid button')!.click()
  expect(cardCount()).toBe(1)
})

it('retains an unreadable entry if a title reuses its key', () => {
  const raw = JSON.stringify({ 'tmdb:movie:7': { id: 'legacy' }, 'tmdb:tv:9': series })
  localStorage.setItem(LS_FAVS_KEY, raw)
  save().click()
  expect(read()).toBe(raw)
  renderFavorites()
  expect(cardCount()).toBe(1)
})

it('undo restores original stored metadata, not the sanitized card', () => {
  const original = { ...series, vote_average: 'legacy', providerExtension: { old: true } }
  localStorage.setItem(LS_FAVS_KEY, JSON.stringify({ 'tmdb:tv:9': original }))
  renderFavorites()
  document.querySelector<HTMLButtonElement>('.remove-btn')!.click()
  expect(JSON.parse(read()!)).toEqual({})
  save().click()
  const undo = Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Undo')!
  undo.click()
  expect(JSON.parse(read()!)).toEqual({ 'tmdb:tv:9': original, 'tmdb:movie:7': film })
})

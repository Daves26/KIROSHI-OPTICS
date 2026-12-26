import { afterEach, expect, it, vi } from 'vitest'
import { getAnimeDetail } from './anilist.js'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('shares identical pending media requests without mixing distinct IDs', async () => {
  const fetch = vi.fn().mockImplementation((_: string, init: RequestInit) => {
    const id = JSON.parse(String(init.body)).variables.id
    return { ok: true, json: () => ({ data: { Media: { id, title: { english: 'Test' } } } }) }
  })
  vi.stubGlobal('fetch', fetch)
  const result = await Promise.all([getAnimeDetail(21), getAnimeDetail(21), getAnimeDetail(25)])
  expect(result.map(item => item.id)).toEqual([21, 21, 25])
  expect((await getAnimeDetail(21)).id).toBe(21)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('releases a stalled AniList response so a future attempt can succeed', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn()
    .mockImplementationOnce((_: string, { signal }: RequestInit) => ({
      ok: true,
      json: () => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('stalled')))),
    }))
    .mockResolvedValueOnce({ ok: true, json: () => ({ data: { Media: { id: 21, title: {} } } }) })
  vi.stubGlobal('fetch', fetch)
  const timedOut = expect(getAnimeDetail(21)).rejects.toThrow('stalled')
  await vi.advanceTimersByTimeAsync(15000)
  await timedOut
  expect((await getAnimeDetail(21)).id).toBe(21)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('makes aired episodes selectable while the series has no final episode count', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: { Media: {
      id: 21, title: { english: 'One Piece' }, status: 'RELEASING', format: 'TV',
      episodes: null, nextAiringEpisode: { episode: 1181, airingAt: 4102444800 },
      airingSchedule: { nodes: [{ episode: 1123, airingAt: 1743854400 }] },
    } } }),
  }))
  expect((await getAnimeDetail(21)).episodes).toBe(1180)
})

it.each([
  { label: 'partial future schedule', status: 'RELEASING', planned: 24, next: 4, nodes: [1, 2], expected: 3 },
  { label: 'airing without a next date', status: 'RELEASING', planned: 24, next: null, nodes: [1, 2], expected: 2 },
  { label: 'announced count without air dates', status: 'RELEASING', planned: 24, next: null, nodes: [], expected: 0 },
  { label: 'finished season without a schedule', status: 'FINISHED', planned: 12, next: null, nodes: [], expected: 12 },
  { label: 'film before premiere', status: 'NOT_YET_RELEASED', format: 'MOVIE', planned: null, next: null, nodes: [], expected: 0 },
  { label: 'released film with no count', status: 'FINISHED', format: 'MOVIE', planned: null, next: null, nodes: [], expected: 1 },
])('separates planned episodes from available episodes: $label', async ({ status, format = 'TV', planned, next, nodes, expected }) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: () => ({ data: { Media: {
      id: 7, title: { english: 'Fixture' }, format, status, episodes: planned,
      nextAiringEpisode: next ? { episode: next, airingAt: 4102444800 } : null,
      airingSchedule: { nodes: nodes.map(episode => ({ episode, airingAt: 1600000000 })) },
    } } }),
  }))
  const data = await getAnimeDetail(7)
  expect(data.episodes).toBe(expected)
  expect(data.announcedEpisodes).toBe(format === 'MOVIE' ? 1 : planned)
})

import { afterEach, expect, it, vi } from 'vitest'
import { getAnimeDetail } from './anilist.js'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('makes aired episodes selectable while the series has no final episode count', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: { Media: {
      id: 21, title: { english: 'One Piece' }, status: 'RELEASING', format: 'TV',
      episodes: null, nextAiringEpisode: { episode: 1181 },
      airingSchedule: { nodes: [{ episode: 1123, airingAt: 1743854400 }] },
    } } }),
  }))
  expect((await getAnimeDetail(21)).episodes).toBe(1180)
})

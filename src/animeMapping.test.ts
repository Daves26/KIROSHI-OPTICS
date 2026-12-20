import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mapAnimeEpisode } from './animeMapping.js'
import { SOURCES } from './constants.js'
import { tmdb } from './api.js'

vi.mock('./api.js', () => ({ tmdb: vi.fn() }))

describe('AniList to TMDB episode index', () => {
  beforeEach(() => vi.mocked(tmdb).mockReset())

  it.each([
    [527, 1, 60572, 1, 1],        // Pokémon
    [20958, 1, 1429, 2, 1],       // Attack on Titan S2
    [131681, 1, 1429, 4, 17],     // Final Season Part 2
    [131681, 12, 1429, 4, 28],
    [20, 52, 46260, 1, 52],       // Naruto's absolute numbering
    [20, 53, 46260, 2, 53],
    [21, 62, 37854, 2, 62],       // One Piece
    [21, 1156, 37854, 23, 1156],
    [18397, 1, 1429, 0, 7],       // Non-contiguous specials
    [18397, 2, 1429, 0, 13],
  ])('maps AniList %i episode %i', async (aniId, ep, id, season, episode) => {
    expect(await mapAnimeEpisode(aniId, ep)).toEqual({ id, season, episode })
    expect(tmdb).not.toHaveBeenCalled()
  })

  it('uses the movie route for films even if a TV special is also listed', async () => {
    expect(await SOURCES.vidrift!.getAnime!(5, 1, 'MOVIE')).toBe('https://embed.vidrift.net/embed/movie/11299')
    expect(await SOURCES.vidrift!.getAnime!(21519, 1, 'MOVIE')).toBe('https://embed.vidrift.net/embed/movie/372058')
    expect(await SOURCES.vidrift!.getAnime!(18397, 3, 'OVA')).toBe('https://embed.vidrift.net/embed/tv/1429/0/14')
  })

  it('resolves competing season orders with the actual TMDB episode list', async () => {
    vi.mocked(tmdb).mockResolvedValueOnce({ seasons: [{ season_number: 1 }] })
      .mockResolvedValueOnce({ episodes: [{ episode_number: 25 }] })
    expect(await mapAnimeEpisode(145064, 1, 'TV')).toEqual({ id: 95479, season: 1, episode: 25 })
    expect(tmdb).toHaveBeenNthCalledWith(1, '/tv/95479')
    expect(tmdb).toHaveBeenNthCalledWith(2, '/tv/95479/season/1')
  })

  it('rejects missing episodes and irreducible ambiguities', async () => {
    vi.mocked(tmdb).mockResolvedValueOnce({ seasons: [{ season_number: 1 }] })
      .mockResolvedValueOnce({ episodes: [{ episode_number: 24 }] })
      .mockResolvedValueOnce({ seasons: [{ season_number: 1 }, { season_number: 2 }] })
    expect(await mapAnimeEpisode(145064, 1, 'TV')).toBeUndefined()
    expect(await mapAnimeEpisode(145064, 1, 'TV')).toBeUndefined()
    expect(await mapAnimeEpisode(32, 1, 'MOVIE')).toBeUndefined()
    expect(await mapAnimeEpisode(131681, 13)).toBeUndefined()
    expect(await mapAnimeEpisode(199, 2)).toBeUndefined()
    expect(await mapAnimeEpisode(21, 0)).toBeUndefined()
    expect(await mapAnimeEpisode(21, 1.5)).toBeUndefined()
    expect(await mapAnimeEpisode(999999999, 1)).toBeUndefined()
  })
})

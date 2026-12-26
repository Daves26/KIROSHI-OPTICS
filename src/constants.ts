/// <reference types="vite/client" />

import type { HomeRowConfig, SourcesMap, SourceKey, VideoSource } from './types.js'
import { cinezoSource } from './cinezo.js'

export const TMDB_TOKEN: string = import.meta.env.VITE_TMDB_ACCESS_TOKEN
export const TMDB_BASE: string = 'https://api.themoviedb.org/3'
export const IMG_BASE: string = 'https://image.tmdb.org/t/p'

export const CACHE_KEY: string = 'kiroshi_api_cache'
export const SEARCH_DEBOUNCE_MS: number = 320
export function limitedNetwork(): boolean {
  const network = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string; downlink?: number }
  }).connection
  if (network) return !!network.saveData || /^(slow-2g|2g|3g)$/.test(network.effectiveType ?? '') || (network.downlink ?? Infinity) <= 1
  // Some browsers only expose navigation timing, not the Network Information API.
  const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  return !!navigation && navigation.responseStart - navigation.requestStart >= 400
}
export const SKELETON_COUNT_HOME: number = 8
export const SKELETON_COUNT_SEARCH: number = 6

function pathSource(name: string, host: string, separator = '/', suffix = ''): VideoSource {
  const base = 'https://' + host
  return {
    name,
    getMovie: id => base + '/movie/' + id + suffix,
    getTv: (id, season, episode) => base + '/tv/' + [id, season, episode].join(separator) + suffix,
  }
}

function animeSource(name: string, host: string, suffix = ''): VideoSource {
  return {
    ...pathSource(name, host),
    getAnime: (id, episode = 1) => `https://${host}/anime/${id}/${episode}${suffix}`,
  }
}

function querySource(name: string, host: string): VideoSource {
  return {
    name,
    getMovie: id => `https://${host}/embed/movie?tmdb=${id}`,
    getTv: (id, s, e) => `https://${host}/embed/tv?tmdb=${id}&season=${s}&episode=${e}`,
  }
}

export const SOURCES: SourcesMap = {
  cinezo: cinezoSource,
  '111movies': pathSource('111Movies', '111movies.net'),
  videasy: animeSource('VidEasy', 'player.videasy.net'),
  moviesapi: pathSource('MoviesAPI', 'moviesapi.to', '-'),
  vidsrc: querySource('VidSrc', 'vidsrc.me'),
  vidrock: pathSource('VidRock', 'vidrock.net', '-'),
  vidnest: animeSource('VidNest', 'vidnest.fun', '/sub'),
  vidlink: pathSource('VidLink', 'vidlink.pro', '/', '?player=primary'),
  'vidsrc.xyz': querySource('VidSrc.xyz', 'vidsrc.xyz'),
  'vidsrc.icu': pathSource('VidSrc.icu', 'vidsrc.icu/embed'),
  rivestream: {
    name: 'RiveStream',
    getMovie: id => `https://rivestream.org/embed?type=movie&id=${id}`,
    getTv: (id, s, e) => `https://rivestream.org/embed?type=tv&id=${id}&season=${s}&episode=${e}`,
  },
  vidcore: pathSource('VidCore', 'vidcore.net'),
  vidfast: pathSource('VidFast', 'vidfast.pro'),
  vidking: animeSource('VidKing', 'www.vidking.net/embed'),
  vidlinkpro: pathSource('VidLink Pro', 'vidlink.pro'),
  'vsembed.su': querySource('Vsembed.su', 'vsembed.su'),
  'vidsrc-embed.ru': querySource('VidSrc-Embed.ru', 'vidsrc-embed.ru'),
  vidrift: {
    ...pathSource('VidRift', 'embed.vidrift.net/embed'),
    async getAnime(id, episode = 1, format) {
      const { mapAnimeEpisode } = await import('./animeMapping.js')
      const target = await mapAnimeEpisode(Number(id), episode, format)
      if (!target) return
      return target.season === null
        ? this.getMovie(target.id)
        : this.getTv(target.id, target.season, target.episode)
    },
  },
  vidora: pathSource('Vidora', 'vidora.ac'),
  '1src': pathSource('1src', 'www.1src.org/embed'),
  xpass: pathSource('XPass', 'play.xpass.top/e', '/', '?autostart=true'),
}

export const DEFAULT_SOURCE: SourceKey = 'cinezo'

export const LS_SOURCE_KEY: string = 'kiroshi_source'
export const LS_FAVS_KEY: string = 'kiroshi_favs'
export const LS_WATCHING_KEY: string = 'kiroshi_watching'

export const SITE_NAME: string = 'KIROSHI OPTICS'
export const CLASSES = {
  VIEW_ACTIVE: 'active',
  HIDDEN: 'hidden',
  RESULT_CARD: 'result-card',
  FAV_BTN: 'fav-btn',
  EPISODE_ITEM: 'episode-item',
} as const

export const HOME_ROWS: ReadonlyArray<HomeRowConfig> = [
  { id: 'top-series', title: 'Top Rated Series', path: '/tv/top_rated' },
  { id: 'top-movies', title: 'Top Rated Movies', path: '/movie/top_rated' },
  { id: 'sci-fi-fantasy', title: 'Sci-Fi & Fantasy', path: '/discover/movie?with_genres=878,14' },
  { id: 'drama', title: 'Drama', path: '/discover/movie?with_genres=18' },
  { id: 'comedy', title: 'Comedy', path: '/discover/movie?with_genres=35' },
  { id: 'thriller-mystery', title: 'Thriller & Mystery', path: '/discover/movie?with_genres=53,9648' },
  { id: 'documentaries', title: 'Documentaries', path: '/discover/movie?with_genres=99' },
  { id: 'animation', title: 'Animation', path: '/discover/movie?with_genres=16' },
  { id: 'action-adventure', title: 'Action & Adventure', path: '/discover/movie?with_genres=28,12' },
  { id: 'horror', title: 'Horror', path: '/discover/movie?with_genres=27' },
  { id: 'trending', title: 'Trending Now', path: '/trending/all/day' },
  { id: 'popular-movies', title: 'Popular Movies', path: '/movie/popular' },
] as const

export const ANIME_ROWS = [
  { id: 'trending-anime', title: 'Trending Anime' },
  { id: 'popular-anime', title: 'Popular Anime' },
] as const

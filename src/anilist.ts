import type { AniListMedia, AniListAiringSchedule, NormalizedAnime, AniListDetailResponse } from './types.js'
import { readCache, writeCache } from './cache.js'

const ANILIST_API = 'https://graphql.anilist.co'
const CACHE_KEY = 'kiroshi_anilist_cache'
const CARD_FIELDS = `
  id
  title { romaji english }
  coverImage { large medium }
  seasonYear
  averageScore
`

const LIST_QUERY = `
query ($search: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { hasNextPage }
    media(search: $search, type: ANIME, sort: $sort, isAdult: false) { ${CARD_FIELDS} }
  }
}`

const MEDIA_DETAIL_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    ${CARD_FIELDS}
    bannerImage episodes format status genres
    description(asHtml: false)
    nextAiringEpisode { episode }
    airingSchedule(notYetAired: false) { nodes { episode airingAt } }
    studios(isMain: true) { nodes { name } }
  }
}`

// API call helper with retry
const MAX_RETRIES: number = 2
const RETRY_DELAY_MS: number = 1500

interface GraphQLResponse<T = unknown> {
  data: T
  errors?: Array<{ message: string }>
}

async function anilistQuery<T = unknown>(
  query: string,
  variables: Record<string, unknown> = {},
  retries: number = 0
): Promise<T> {
  const cacheKey = JSON.stringify({ query, variables })

  const cached = readCache<T>(CACHE_KEY, cacheKey)
  if (cached) return cached

  try {
    const res = await fetch(ANILIST_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    })

    if (!res.ok) {
      if (res.status === 429 && retries < MAX_RETRIES) {
        const seconds = parseInt(res.headers.get('Retry-After') ?? '', 10)
        const waitMs = Number.isNaN(seconds) ? RETRY_DELAY_MS * (retries + 1) : seconds * 1000
        window.dispatchEvent(new CustomEvent('ratelimit', {
          detail: { waitMs, retries, source: 'anilist' }
        }))

        await new Promise(r => setTimeout(r, waitMs))
        return anilistQuery<T>(query, variables, retries + 1)
      }
      throw new Error(`AniList API error: ${res.status}`)
    }

    const json: GraphQLResponse<T> = await res.json()
    if (json.errors) throw new Error(json.errors[0]?.message ?? 'AniList error')

    writeCache(CACHE_KEY, cacheKey, json.data)
    return json.data
  } catch (err: any) {
    // Network error - retry
    if (retries < MAX_RETRIES && (err.name === 'TypeError' || err.message?.includes('fetch'))) {
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS * (retries + 1)))
      return anilistQuery<T>(query, variables, retries + 1)
    }
    throw err
  }
}

interface AnimePage {
  pageInfo: { hasNextPage: boolean }
  media: AniListMedia[]
}

async function animePage(sort: 'TRENDING_DESC' | 'POPULARITY_DESC', page: number, perPage: number, search?: string) {
  const { Page } = await anilistQuery<{ Page: AnimePage }>(LIST_QUERY, { page, perPage, sort: [sort], search })
  return { results: Page.media.map(normalizeAnime), hasNextPage: Page.pageInfo.hasNextPage }
}

export const searchAnime = (query: string, page = 1, perPage = 20) => animePage('TRENDING_DESC', page, perPage, query)
export const getTrendingAnimePage = (page = 1, perPage = 20) => animePage('TRENDING_DESC', page, perPage)
export const getPopularAnimePage = (page = 1, perPage = 20) => animePage('POPULARITY_DESC', page, perPage)

function normalizeAnime(media: AniListMedia): NormalizedAnime {
  return {
    id: media.id,
    title: media.title.english || media.title.romaji || 'Unknown',
    media_type: 'anime',
    year: String(media.seasonYear ?? ''),
    rating: media.averageScore ? (media.averageScore / 10).toFixed(1) : null,
    poster_path: media.coverImage?.large ?? media.coverImage?.medium ?? null,
  }
}

type AnimeDetails = AniListMedia & {
  bannerImage?: string | null
  episodes?: number | null
  description?: string | null
  format: string
  status: string
  genres: string[]
  nextAiringEpisode?: { episode: number } | null
  studios?: { nodes: Array<{ name: string }> }
  airingSchedule?: { nodes: AniListAiringSchedule[] }
}

export async function getAnimeDetail(id: number): Promise<AniListDetailResponse> {
  const { Media: media } = await anilistQuery<{ Media: AnimeDetails }>(MEDIA_DETAIL_QUERY, { id })
  const airingSchedule = media.airingSchedule?.nodes ?? []
  const format = media.format || 'TV'
  let episodes = format === 'MOVIE' ? 1 : media.episodes ?? 0
  if (!episodes && media.status === 'RELEASING') {
    const aired = airingSchedule.filter(ep => ep.airingAt <= Date.now() / 1000)
    episodes = Math.max(0, (media.nextAiringEpisode?.episode ?? 1) - 1, ...aired.map(ep => ep.episode))
  }
  return {
    ...normalizeAnime(media), format, episodes, airingSchedule,
    banner_path: media.bannerImage ?? null,
    overview: media.description?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() ?? '',
    genres: media.genres || [],
    studios: media.studios?.nodes?.map(s => s.name) ?? [],
  }
}

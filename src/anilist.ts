// ═══════════════════════════════════════
// ANILIST API — GraphQL queries for anime
// ═══════════════════════════════════════

import type {
  AniListMedia,
  AniListSearchResponse,
  AniListPageInfo,
  AniListAiringSchedule,
  NormalizedAnime,
  AniListDetailResponse,
} from './types.js'
import { readCache, writeCache } from './cache.js'

const ANILIST_API: string = 'https://graphql.anilist.co'

// ═══════════════════════════════════════
// GraphQL Fragments — DRY for all queries
// ═══════════════════════════════════════

// Search and shelves need only the fields displayed by a card.
const MEDIA_LIST_FRAGMENT: string = `
  fragment MediaListFields on Media {
    id
    title {
      romaji
      english
      native
    }
    coverImage {
      large
      medium
    }
    bannerImage
    episodes
    season
    seasonYear
    format
    status
    averageScore
    genres
  }
`

// GraphQL queries
const SEARCH_QUERY: string = `
${MEDIA_LIST_FRAGMENT}
query ($search: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      total
      currentPage
      lastPage
      hasNextPage
    }
    media(search: $search, type: ANIME, sort: $sort, isAdult: false) {
      ...MediaListFields
    }
  }
}`

const TRENDING_QUERY: string = `
${MEDIA_LIST_FRAGMENT}
query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      total
      hasNextPage
    }
    media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
      ...MediaListFields
    }
  }
}`

const POPULAR_QUERY: string = `
${MEDIA_LIST_FRAGMENT}
query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      total
      hasNextPage
    }
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
      ...MediaListFields
    }
  }
}`

const MEDIA_DETAIL_QUERY: string = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title {
      romaji
      english
      native
    }
    coverImage {
      large
      medium
    }
    bannerImage
    episodes
    season
    seasonYear
    format
    status
    averageScore
    genres
    description(asHtml: false)
    nextAiringEpisode { episode }
    airingSchedule(notYetAired: false) {
      nodes {
        episode
        airingAt
      }
    }
    studios(isMain: true) {
      nodes {
        name
      }
    }
  }
}`

// Cache
const CACHE_KEY: string = 'kiroshi_anilist_cache'

function getCached<T = unknown>(key: string): T | null {
  return readCache<T>(CACHE_KEY, key)
}

function setCache(key: string, data: unknown): void {
  writeCache(CACHE_KEY, key, data)
}

// API call helper with retry
const MAX_RETRIES: number = 2
const RETRY_DELAY_MS: number = 1500

interface GraphQLResponse<T = unknown> {
  data: T
  errors?: Array<{ message: string; locations?: Array<{ line: number; column: number }> }>
}

async function anilistQuery<T = unknown>(
  query: string,
  variables: Record<string, unknown> = {},
  retries: number = 0
): Promise<T> {
  const cacheKey = JSON.stringify({ query, variables })

  const cached = getCached<T>(cacheKey)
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
        // Parse Retry-After header (seconds or HTTP-date)
        const retryAfter = res.headers.get('Retry-After')
        let waitMs = RETRY_DELAY_MS * (retries + 1) // fallback

        if (retryAfter) {
          const seconds = parseInt(retryAfter, 10)
          if (!isNaN(seconds)) {
            waitMs = seconds * 1000
          }
        }

        // Emit rate-limit event so UI can show countdown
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

    setCache(cacheKey, json.data)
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

// Public API functions
export async function searchAnime(
  query: string,
  page: number = 1,
  perPage: number = 20
): Promise<AniListSearchResponse> {
  const data = await anilistQuery<{ Page: { pageInfo: AniListPageInfo; media: AniListMedia[] } }>(
    SEARCH_QUERY,
    {
      search: query,
      page,
      perPage,
      sort: ['TRENDING_DESC'],
    }
  )

  const pageInfo = data.Page.pageInfo
  const items = data.Page.media.map(normalizeAnime)

  return {
    results: items,
    total: pageInfo.total,
    page: pageInfo.currentPage,
    totalPages: pageInfo.lastPage,
    hasNextPage: pageInfo.hasNextPage,
  }
}

export interface AnimePage {
  results: NormalizedAnime[]
  hasNextPage: boolean
}

export async function getTrendingAnimePage(page: number = 1, perPage: number = 20): Promise<AnimePage> {
  const data = await anilistQuery<{ Page: { pageInfo: { hasNextPage: boolean }; media: AniListMedia[] } }>(TRENDING_QUERY, { page, perPage })
  return { results: data.Page.media.map(normalizeAnime), hasNextPage: data.Page.pageInfo.hasNextPage }
}

export async function getPopularAnimePage(page: number = 1, perPage: number = 20): Promise<AnimePage> {
  const data = await anilistQuery<{ Page: { pageInfo: { hasNextPage: boolean }; media: AniListMedia[] } }>(POPULAR_QUERY, { page, perPage })
  return { results: data.Page.media.map(normalizeAnime), hasNextPage: data.Page.pageInfo.hasNextPage }
}

export async function getAnimeDetail(id: number): Promise<AniListDetailResponse> {
  const data = await anilistQuery<{ Media: AnimeDetails }>(MEDIA_DETAIL_QUERY, { id })
  return normalizeAnimeDetail(data.Media)
}

// Normalize AniList response to our format
function normalizeAnime(media: AniListMedia): NormalizedAnime {
  const title: string = media.title.english || media.title.romaji || 'Unknown'
  const nativeTitle: string = media.title.native || ''
  const format: string = media.format || 'TV'
  const isMovie: boolean = format === 'MOVIE'
  const episodes: number = media.episodes ?? 0

  return {
    id: media.id,
    title,
    nativeTitle,
    media_type: 'anime',
    format,
    episodes: isMovie ? 1 : episodes,
    season: String(media.seasonYear ?? ''),
    year: String(media.seasonYear ?? ''),
    rating: media.averageScore ? (media.averageScore / 10).toFixed(1) : null,
    score: media.averageScore ?? null,
    genres: media.genres || [],
    poster_path: media.coverImage?.large ?? media.coverImage?.medium ?? null,
    banner_path: media.bannerImage ?? null,
    overview: media.description ? stripHtml(media.description) : '',
    status: media.status,
    // For VidEasy compatibility
    posterUrl: media.coverImage?.large ?? media.coverImage?.medium ?? null,
  }
}

type AnimeDetails = AniListMedia & {
  nextAiringEpisode?: { episode: number } | null
  studios?: { nodes: Array<{ name: string }> }
  airingSchedule?: { nodes: AniListAiringSchedule[] }
}

function normalizeAnimeDetail(media: AnimeDetails): AniListDetailResponse {
  const normalized: NormalizedAnime = normalizeAnime(media)
  const airingSchedule = media.airingSchedule?.nodes ?? []
  // Long-running series (e.g. One Piece) may have no final episode count yet.
  if (!normalized.episodes && media.status === 'RELEASING') {
    const aired = airingSchedule.filter(ep => ep.airingAt <= Date.now() / 1000)
    normalized.episodes = Math.max(0, (media.nextAiringEpisode?.episode ?? 1) - 1, ...aired.map(ep => ep.episode))
  }

  // Add studios
  const studios: string[] = media.studios?.nodes?.map(s => s.name) ?? []

  return { ...normalized, studios, airingSchedule }
}

// Utility: strip HTML tags from AniList descriptions (regex-based, no DOM manipulation)
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
}

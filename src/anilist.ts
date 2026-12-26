import type { AniListMedia, AniListAiringSchedule, NormalizedAnime, AniListDetailResponse } from './types.js'
import { cachedRequest } from './cache.js'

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
    nextAiringEpisode { episode airingAt }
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

function anilistQuery<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const body = JSON.stringify({ query, variables })
  return cachedRequest(CACHE_KEY, body, () => fetchAnime<T>(body))
}

async function fetchAnime<T>(body: string): Promise<T> {
  for (let retries = 0; ; retries++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    let waitMs = RETRY_DELAY_MS * (retries + 1)
    try {
      const res = await fetch(ANILIST_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body, signal: controller.signal,
      })
      if (res.ok) {
        const json: GraphQLResponse<T> = await res.json()
        if (json.errors) throw new Error(json.errors[0]?.message ?? 'AniList error')
        return json.data
      }
      if (res.status !== 429 || retries === MAX_RETRIES) throw new Error('AniList API error: ' + res.status)
      const seconds = parseInt(res.headers.get('Retry-After') ?? '', 10)
      if (seconds > 10) throw new Error('AniList API error: 429')
      if (seconds >= 0) waitMs = seconds * 1000
      window.dispatchEvent(new CustomEvent('ratelimit', { detail: { waitMs, retries, source: 'anilist' } }))
    } catch (err) {
      if (controller.signal.aborted || retries === MAX_RETRIES || !(err instanceof TypeError)) throw err
    } finally {
      clearTimeout(timer)
    }
    await new Promise(r => setTimeout(r, waitMs))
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
  nextAiringEpisode?: AniListAiringSchedule | null
  studios?: { nodes: Array<{ name: string }> }
  airingSchedule?: { nodes: AniListAiringSchedule[] }
}

export async function getAnimeDetail(id: number): Promise<AniListDetailResponse> {
  const { Media: media } = await anilistQuery<{ Media: AnimeDetails }>(MEDIA_DETAIL_QUERY, { id })
  const schedule = media.airingSchedule?.nodes ?? []
  const next = media.nextAiringEpisode
  // The paginated schedule may omit the actual next broadcast.
  const airingSchedule = next && !schedule.some(s => s.episode === next.episode)
    ? [...schedule, next] : schedule
  const format = media.format || 'TV'
  const announcedEpisodes = format === 'MOVIE' ? 1 : media.episodes ?? null
  // A planned season length is not evidence that its episodes have aired.
  const aired = airingSchedule.filter(s => s.airingAt <= Date.now() / 1000)
  const confirmed = Math.max(0, (next?.episode ?? 1) - 1, ...aired.map(s => s.episode))
  const episodes = media.status === 'NOT_YET_RELEASED' ? 0
    : media.status === 'FINISHED' ? announcedEpisodes ?? confirmed
    : Math.min(announcedEpisodes ?? confirmed, confirmed)
  return {
    ...normalizeAnime(media), format, episodes, announcedEpisodes, airingSchedule,
    banner_path: media.bannerImage ?? null,
    overview: media.description?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() ?? '',
    genres: media.genres || [],
    studios: media.studios?.nodes?.map(s => s.name) ?? [],
  }
}

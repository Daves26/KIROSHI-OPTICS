import type {
  AppState,
  MediaItem, MediaType,
  ContinueWatchingItem,
  ContinueWatchingMap,
  PlaybackPosition,
  FavoritesMap,
} from './types.js'
import { DEFAULT_SOURCE, LS_FAVS_KEY, LS_SOURCE_KEY, LS_WATCHING_KEY, SOURCES } from './constants.js'

// App State
export const state: AppState = {
  currentSerieId: null,
  currentSerieType: null,
  currentSeason: null,
  currentEpisodes: [],
  currentEpIndex: null,
  searchPage: 1,
  searchQuery: '',
  currentCategoryId: null,
  currentPosterPath: null, // Store poster for continue watching
  // Anime specific
  currentAnimeId: null,
  currentAnimeEpisodes: [],
  currentAnimeEpIndex: null,
  // Pending resume (for Continue Watching)
  pendingAnimeResume: null, // { episodeIndex, title }
  _playerSrcBeforeSearch: '',
}

// Source Management
let unsavedSource: string | null = null

export function isRegisteredSource(key: string | null): key is string {
  return key !== null && Object.prototype.hasOwnProperty.call(SOURCES, key)
}

function readSavedSource(): string {
  try {
    const key = localStorage.getItem(LS_SOURCE_KEY)
    if (isRegisteredSource(key)) return key
  } catch {
    // Playback can continue when browser storage is unavailable.
  }
  return DEFAULT_SOURCE
}

export function getActiveSource(animeOnly = false): string {
  const preferred = unsavedSource ?? readSavedSource()
  if (!animeOnly || SOURCES[preferred]?.getAnime) return preferred

  return Object.keys(SOURCES).find(key => SOURCES[key]?.getAnime) ?? DEFAULT_SOURCE
}

export function setActiveSource(key: string): void {
  if (!isRegisteredSource(key)) return

  try {
    localStorage.setItem(LS_SOURCE_KEY, key)
    unsavedSource = null
  } catch {
    unsavedSource = key
  }
}

// Favorites Management
export function mediaKey(item: { id: number; media_type: MediaType | 'person' }): string {
  return `${item.media_type === 'anime' ? 'anilist' : 'tmdb'}:${item.media_type}:${item.id}`
}

// Retain the original values on disk, even if a damaged row cannot be displayed.
interface FavoriteRow { key: string; value: unknown; item?: MediaItem }

function readableFavorite(value: unknown): MediaItem | undefined {
  if (!value || typeof value !== 'object') return
  const v = value as Record<string, unknown>
  const { id, media_type } = v
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 ||
      (media_type !== 'movie' && media_type !== 'tv' && media_type !== 'anime')) return
  const title = typeof v.title === 'string' && v.title.trim() ? v.title : v.name
  if (typeof title !== 'string' || !title.trim()) return
  const date = typeof v.release_date === 'string' ? v.release_date : v.first_air_date
  // Optional metadata from older versions may have a different shape.
  return {
    id, media_type, title,
    overview: typeof v.overview === 'string' ? v.overview : undefined,
    poster_path: typeof v.poster_path === 'string' ? v.poster_path :
      typeof v.posterUrl !== 'string' && typeof v.backdrop_path === 'string' ? v.backdrop_path : undefined,
    posterUrl: typeof v.posterUrl === 'string' ? v.posterUrl : undefined,
    year: typeof v.year === 'string' || typeof v.year === 'number' ? String(v.year) :
      typeof date === 'string' ? date.slice(0, 4) : undefined,
    rating: typeof v.rating === 'string' ? v.rating : undefined,
    vote_average: typeof v.vote_average === 'number' && Number.isFinite(v.vote_average) ? v.vote_average : undefined,
  }
}

function encodeRows(rows: FavoriteRow[]): string {
  return JSON.stringify(Object.fromEntries(rows.map(row => [row.key, row.value])))
}

function readFavoriteRows(migrate = false): FavoriteRow[] {
  const raw = localStorage.getItem(LS_FAVS_KEY)
  if (raw === null) return []
  const stored: unknown = JSON.parse(raw)
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) throw new Error('Unreadable watchlist')
  const rows = Object.entries(stored).map(([key, value]) => ({ key, value, item: readableFavorite(value) }))
  // Migrate only when every key is unambiguous. Never overwrite an existing opaque record.
  const keys = rows.map(row => row.item ? mediaKey(row.item) : row.key)
  if (keys.some((key, i) => key !== rows[i]!.key) && new Set(keys).size === rows.length) {
    rows.forEach((row, i) => { row.key = keys[i]! })
    if (migrate) {
      try { localStorage.setItem(LS_FAVS_KEY, encodeRows(rows)) } catch { /* Still usable read-only, e.g. storage full. */ }
    }
  }
  return rows
}

export function readWatchlist() {
  try {
    const items: FavoritesMap = {}
    let unreadable = 0
    for (const { item } of readFavoriteRows(true)) {
      if (item) items[mediaKey(item)] = item
      else unreadable++
    }
    return { items, unreadable }
  } catch {
    // A failed read is not an empty watchlist. Mutators use the throwing reader above.
    return null
  }
}

export function getFavorites(): FavoritesMap {
  return readWatchlist()?.items ?? {}
}

function writeFavorites(rows?: FavoriteRow[]): void {
  if (rows) localStorage.setItem(LS_FAVS_KEY, encodeRows(rows))
  else localStorage.removeItem(LS_FAVS_KEY)
  window.dispatchEvent(new StorageEvent('storage', { key: LS_FAVS_KEY }))
}

function matchingRow(row: FavoriteRow, key: string): boolean {
  return !!row.item && mediaKey(row.item) === key
}

export function toggleFavorite(item: MediaItem): boolean {
  const rows = readFavoriteRows(), key = mediaKey(item)
  if (rows.some(row => matchingRow(row, key))) {
    writeFavorites(rows.filter(row => !matchingRow(row, key)))
    return false
  }
  if (rows.some(row => row.key === key)) throw new Error('Stored watchlist entry cannot be replaced')
  rows.push({ key, value: item, item })
  writeFavorites(rows)
  return true
}

export function isFavorite(item: Pick<MediaItem, 'id' | 'media_type'>): boolean {
  return !!getFavorites()[mediaKey(item)]
}

export function removeFavoriteWithUndo(item: Pick<MediaItem, 'id' | 'media_type'>): (() => void) | null {
  const rows = readFavoriteRows(), key = mediaKey(item)
  const removed = rows.map((row, index) => ({ row, index })).filter(({ row }) => matchingRow(row, key))
  if (!removed.length) return null
  writeFavorites(rows.filter(row => !matchingRow(row, key)))
  // Undo restores the original records, not the sanitized view, and keeps newer additions.
  return () => {
    const latest = readFavoriteRows()
    if (latest.some(row => matchingRow(row, key))) return
    for (const { row, index } of removed) {
      if (latest.some(other => other.key === row.key)) throw new Error('Stored watchlist entry cannot be replaced')
      latest.splice(index, 0, row)
    }
    writeFavorites(latest)
  }
}

export function clearFavorites(): void {
  writeFavorites()
}

// Continue Watching
function readWatchingHistory(): ContinueWatchingMap | null {
  let raw: string | null
  try {
    raw = localStorage.getItem(LS_WATCHING_KEY)
  } catch {
    return null
  }

  try {
    const stored = JSON.parse(raw || '{}')
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
    return Object.fromEntries(Object.entries(stored as ContinueWatchingMap).filter(([key, item]) =>
      item?.id === key && typeof item.title === 'string' &&
      ['movie', 'tv', 'anime'].includes(item.media_type) &&
      (Number.isSafeInteger(item.tmdbId) || (item.tmdbId == null && item.media_type === 'anime' && /^\d+$/.test(key))) &&
      (item.poster_path == null || typeof item.poster_path === 'string') &&
      (item.watchedAt == null || Number.isFinite(item.watchedAt)) &&
      (item.episode == null || Number.isInteger(item.episode)) &&
      (item.season == null || Number.isInteger(item.season))
    ))
  } catch {
    return {}
  }
}

function writeWatchingHistory(data: ContinueWatchingMap): boolean {
  try {
    localStorage.setItem(LS_WATCHING_KEY, JSON.stringify(data))
  } catch {
    return false
  }
  window.dispatchEvent(new StorageEvent('storage', { key: LS_WATCHING_KEY }))
  return true
}

export function historyEntry(id: string) {
  return readWatchingHistory()?.[id]
}

export function getContinueWatching(): ContinueWatchingItem[] {
  const data = readWatchingHistory() ?? {}
  // Return sorted by last watched (most recent first), limit 20
  return Object.values(data).filter(item => !item.hidden)
    .sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0))
    .slice(0, 20)
}

export type WatchingSelection = Omit<ContinueWatchingItem, 'watchedAt'> & { watchedAt?: number }

function episodeKey(item: WatchingSelection): string {
  return `${item.season ?? 0}:${item.episode}`
}

export function getPlaybackPosition(item: Partial<PlaybackPosition>): PlaybackPosition | undefined {
  const { currentTime, duration, progress, completed } = item
  if (typeof currentTime !== 'number' || !Number.isFinite(currentTime) || currentTime < 0 ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || currentTime > duration ||
      typeof progress !== 'number' || !Number.isFinite(progress) || progress < 0 || progress > 100) return
  return { currentTime, duration, progress, completed: completed === true }
}

export function saveContinueWatching(item: WatchingSelection): void {
  const data = readWatchingHistory()
  if (!data) return
  const previous = data[item.id]
  const entry: ContinueWatchingItem = { ...item, watchedAt: Date.now() }
  if (previous?.media_type === item.media_type && previous.tmdbId === item.tmdbId) {
    // Keep one shelf card per title, but remember each episode independently.
    const positions = previous.episodePositions
    if (positions) entry.episodePositions = positions
    const saved = item.episode == null ? previous : positions?.[episodeKey(item)]
    if (saved && item.progress == null) Object.assign(entry, getPlaybackPosition(saved))
  }
  data[item.id] = entry
  writeWatchingHistory(data)
}

export function savePlaybackPosition(item: WatchingSelection, position: PlaybackPosition): void {
  const data = readWatchingHistory()
  const entry = data?.[item.id]
  // Another tab may have removed this title or moved on to a different episode.
  if (!data || !entry || entry.tmdbId !== item.tmdbId || entry.media_type !== item.media_type ||
      entry.episode !== item.episode || entry.season !== item.season) return
  Object.assign(entry, position, { watchedAt: Date.now() })
  if (item.episode != null) {
    entry.episodePositions = { ...entry.episodePositions, [episodeKey(item)]: position }
  }
  writeWatchingHistory(data)
}

export function hideFromContinueWatching(id: string): boolean {
  const data = readWatchingHistory()
  if (!data?.[id]) return false
  data[id].hidden = true
  return writeWatchingHistory(data)
}

export function removeFromContinueWatching(id: string): boolean {
  const data = readWatchingHistory()
  if (!data?.[id]) return false

  delete data[id]
  return writeWatchingHistory(data)
}


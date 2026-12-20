// ═══════════════════════════════════════
// TYPE DEFINITIONS — KIROSHI OPTICS
// ═══════════════════════════════════════

// ── TMDB API Types ─────────────────────
export interface TmdbMedia {
  id: number;
  title?: string;
  name?: string;
  media_type: 'movie' | 'tv' | 'person';
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  genre_ids?: number[];
  popularity?: number;
  vote_count?: number;
  adult?: boolean;
  video?: boolean;
  original_language?: string;
  original_title?: string;
  original_name?: string;
}

export interface TmdbSearchResponse {
  page: number;
  results: TmdbMedia[];
  total_pages: number;
  total_results: number;
}

export interface TmdbDetailResponse {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  vote_average?: number;
  vote_count?: number;
  release_date?: string;
  first_air_date?: string;
  runtime?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
  seasons?: TmdbSeason[];
  genres?: Array<{ id: number; name: string }>;
  status?: string;
  tagline?: string;
  original_language?: string;
  popularity?: number;
  adult?: boolean;
  video?: boolean;
  homepage?: string;
  imdb_id?: string;
  credits?: {
    cast?: Array<{
      id: number;
      name: string;
      character: string;
      profile_path?: string | null;
    }>;
    crew?: Array<{
      id: number;
      name: string;
      job: string;
      department: string;
      profile_path?: string | null;
    }>;
  };
  videos?: {
    results: Array<{
      id: string;
      key: string;
      name: string;
      site: string;
      size: number;
      type: string;
    }>;
  };
  similar?: { results: TmdbMedia[] };
  recommendations?: { results: TmdbMedia[] };
}

export interface TmdbSeason {
  id: number;
  name: string;
  overview: string;
  poster_path?: string | null;
  season_number: number;
  air_date?: string;
  episode_count: number;
  episodes?: TmdbEpisode[];
}

export interface TmdbEpisode {
  id: number;
  name: string;
  overview: string;
  episode_number: number;
  season_number: number;
  air_date?: string;
  runtime?: number;
  still_path?: string | null;
  vote_average: number;
  vote_count: number;
  crew: Array<{
    id: number;
    name: string;
    job: string;
    department: string;
  }>;
  guest_stars: Array<{
    id: number;
    name: string;
    character: string;
    order: number;
    profile_path?: string | null;
  }>;
}

// ── AniList API Types ──────────────────
export interface AniListTitle {
  romaji: string;
  english: string;
  native: string;
  userPreferred?: string;
}

export interface AniListCoverImage {
  large: string;
  medium: string;
  extraLarge?: string;
  color?: string;
}

export interface AniListAiringSchedule {
  episode: number;
  airingAt: number; // Unix timestamp
}

export interface AniListMedia {
  id: number;
  title: AniListTitle;
  coverImage: AniListCoverImage;
  bannerImage?: string | null;
  episodes?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  format: string;
  status: string;
  averageScore?: number | null;
  genres: string[];
  description?: string | null;
  isAdult?: boolean;
  meanScore?: number;
  popularity?: number;
  trending?: number;
  favourites?: number;
  startDate?: {
    year: number | null;
    month: number | null;
    day: number | null;
  };
  endDate?: {
    year: number | null;
    month: number | null;
    day: number | null;
  };
  seasonRank?: number;
  duration?: number; // Length of each episode in minutes
  source?: string;
  hashtag?: string;
  synonyms?: string[];
  countryOfOrigin?: string;
}

export interface AniListPageInfo {
  total: number;
  currentPage: number;
  lastPage: number;
  hasNextPage: boolean;
  perPage: number;
}

export interface AniListSearchResponse {
  results: NormalizedAnime[];
  total: number;
  page: number;
  totalPages: number;
  hasNextPage: boolean;
}

export interface AniListDetailResponse extends NormalizedAnime {
  studios: string[];
  airingSchedule: AniListAiringSchedule[];
}

// ── Normalized App Types ───────────────
export type MediaType = 'movie' | 'tv' | 'anime';

export interface MediaItem {
  id: number;
  title: string;
  media_type: MediaType;
  poster_path?: string | null;
  posterUrl?: string; // For AniList compatibility
  banner_path?: string | null;
  backdrop_path?: string | null;
  year?: string;
  rating?: string | null;
  overview?: string;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  // Anime specific
  nativeTitle?: string;
  format?: string;
  episodes?: number;
  season?: string;
  genres?: string[];
  status?: string;
  score?: number;
}

export interface NormalizedAnime {
  id: number;
  title: string;
  nativeTitle: string;
  media_type: 'anime';
  format: string;
  episodes: number;
  season: string;
  year: string;
  rating: string | null;
  score: number | null;
  genres: string[];
  poster_path: string | null;
  posterUrl: string | null;
  banner_path: string | null;
  overview: string;
  status: string;
}

// ── State Types ────────────────────────
export interface PendingResume {
  episode: number;
}

export interface PendingTvResume {
  season: number;
  episode: number;
  title: string;
}

export interface AppState {
  currentSerieId: number | null;
  currentSerieType: 'movie' | 'tv' | null;
  currentSeason: number | null;
  currentEpisodes: TmdbEpisode[];
  currentEpIndex: number | null;
  searchPage: number;
  searchQuery: string;
  currentCategoryId: string | null;
  currentPosterPath: string | null;
  // Anime specific
  currentAnimeId: number | null;
  currentAnimeEpisodes: Array<{ number: number; name: string }>;
  currentAnimeEpIndex: number | null;
  // Pending resume (for Continue Watching)
  pendingAnimeResume: PendingResume | null;
  // Internal state (not serialized)
  _currentTitle?: string;
  _currentAnimeTitle?: string;
  _currentAnimeData?: AniListDetailResponse;
  // Player src saved before search (to restore after cancel)
  _playerSrcBeforeSearch: string;
  _totalSeasons: number | null;
}

// ── Video Source Types ─────────────────
export interface VideoSource {
  name: string;
  getMovie: (id: number | string) => string;
  getTv: (id: number | string, season: number, episode: number) => string;
  getAnime?: (id: number | string, episode?: number, format?: string) => string | Promise<string | undefined>;
}

export type SourceKey = string;

export interface SourcesMap {
  [key: SourceKey]: VideoSource;
}

// ── Continue Watching Types ────────────
export interface PlaybackPosition {
  currentTime: number;
  duration: number;
  progress: number;
  completed: boolean;
}

export interface ContinueWatchingItem extends Partial<PlaybackPosition> {
  id: string;
  tmdbId: number;
  media_type: MediaType;
  title: string;
  poster_path?: string | null;
  posterUrl?: string;
  season?: number;
  episode?: number;
  episodePositions?: Record<string, PlaybackPosition>;
  watchedAt: number;
}

export interface ContinueWatchingMap {
  [id: string]: ContinueWatchingItem;
}

// ── Favorites Types ────────────────────
export interface FavoritesMap {
  [id: string]: MediaItem;
}

// ── DOM Refs Types ─────────────────────
export interface DomRefs {
  homeRows: HTMLElement;
  categoryTitle: HTMLElement;
  categoryGrid: HTMLElement;
  categoryStatus: HTMLElement;
  categoryMore: HTMLButtonElement;
  categorySentinel: HTMLElement;
  hero: HTMLElement;
  searchInput: HTMLInputElement;
  clearBtn: HTMLButtonElement | HTMLElement;
  searchResults: HTMLElement;
  resultsGrid: HTMLElement;
  resultsTitle: HTMLElement;
  resultsCount: HTMLElement;
  loadMore: HTMLElement;
  loadMoreBtn: HTMLButtonElement | HTMLElement;
  favsGrid: HTMLElement;
  detailContent: HTMLElement;
  episodesTitle: HTMLElement;
  episodesContent: HTMLElement;
  playerTitle: HTMLElement;
  playerFrame: HTMLIFrameElement;
  prevEpBtn: HTMLButtonElement;
  nextEpBtn: HTMLButtonElement;
  serverSelect: HTMLSelectElement;
  playerBackText: HTMLElement;
}

export type ViewName = 'home' | 'category' | 'detail' | 'episodes' | 'player' | 'favs';

export interface ViewRefs {
  [key: string]: HTMLElement;
  home: HTMLElement;
  category: HTMLElement;
  detail: HTMLElement;
  episodes: HTMLElement;
  player: HTMLElement;
  favs: HTMLElement;
}

// ── Callback Types ─────────────────────
export type ShowViewCallback = (name: ViewName) => Promise<void> | void;
export type OpenDetailCallback = (id: number, type: 'movie' | 'tv', resume?: PendingTvResume) => void;
export type OpenSeasonCallback = (season: number, title: string, autoPlayEpisode?: number) => void;
export type OpenAnimeCallback = (id: number) => void;
export type OpenAnimeEpisodeCallback = (index: number, title: string) => void;
export type OpenAnimeEpisodesCallback = (title: string) => void;

export interface ViewCallbacks {
  onShowView: ShowViewCallback;
  onOpenCategory: (id: string) => void;
  onOpenDetail: OpenDetailCallback;
  onOpenSeason: OpenSeasonCallback;
  onOpenAnime: OpenAnimeCallback;
  onOpenAnimeEpisode: OpenAnimeEpisodeCallback;
  onOpenAnimeEpisodes: OpenAnimeEpisodesCallback;
  onPlayEpisode: (index: number, title: string) => void;
}

// ── Home Row Types ─────────────────────
export interface HomeRowConfig {
  id: string;
  title: string;
  path: string;
}

// ── Toast Types ────────────────────────
export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastConfig {
  icon: string;
  accent: string;
}

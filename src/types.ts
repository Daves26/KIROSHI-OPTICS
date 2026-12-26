// TMDB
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
  genre_ids?: number[];
  adult?: boolean;
}

export interface TmdbSearchResponse {
  results: TmdbMedia[];
  total_pages: number;
}

export interface TmdbDetailResponse extends Omit<TmdbMedia, 'media_type'> {
  overview?: string;
  runtime?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
  seasons?: TmdbSeason[];
  genres?: Array<{ name: string }>;
  credits?: {
    cast?: Array<{ name: string; character: string; profile_path?: string | null }>;
  };
}

export interface TmdbSeason {
  poster_path?: string | null;
  season_number: number;
  episode_count: number;
  episodes?: TmdbEpisode[];
}

export interface TmdbEpisode {
  name: string;
  overview: string;
  episode_number: number;
  air_date?: string;
  runtime?: number;
  still_path?: string | null;
}

// AniList
export interface AniListAiringSchedule {
  episode: number;
  airingAt: number;
}

export interface AniListMedia {
  id: number;
  title: { romaji: string; english: string | null };
  coverImage?: { large: string; medium: string };
  seasonYear?: number | null;
  averageScore?: number | null;
}

export interface AniListDetailResponse extends NormalizedAnime {
  studios: string[];
  airingSchedule: AniListAiringSchedule[];
  format: string;
  episodes: number; // Number available to browse, not the planned count.
  announcedEpisodes: number | null;
  genres: string[];
  banner_path: string | null;
  overview: string;
}

export type MediaType = 'movie' | 'tv' | 'anime';

export interface MediaItem {
  id: number;
  title: string;
  media_type: MediaType;
  poster_path?: string | null;
  posterUrl?: string;
  year?: string;
  rating?: string | null;
  overview?: string;
  vote_average?: number;
}

export interface NormalizedAnime extends MediaItem {
  media_type: 'anime';
  year: string;
  rating: string | null;
  poster_path: string | null;
}

// State Types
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
  watchlistPlayerSrc?: string;
  seasonNumbers?: number[];
}

// Video Source Types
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

// Continue Watching Types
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
  hidden?: boolean;
  nextEpisode?: number;
  nextSeason?: number;
  episodePositions?: Record<string, PlaybackPosition>;
  watchedAt: number;
}

export type ContinueWatchingMap = Record<string, ContinueWatchingItem>;

// Favorites Types
export type FavoritesMap = Record<string, MediaItem>;

export type ViewName = 'home' | 'category' | 'detail' | 'episodes' | 'player' | 'favs';

export type ViewRefs = Record<ViewName, HTMLElement>;

// Callback Types
export type ShowViewCallback = (name: ViewName) => Promise<void> | void;

export interface ViewCallbacks {
  onShowView: ShowViewCallback;
  onOpenCategory: (id: string) => void;
  onOpenDetail: (id: number, type: 'movie' | 'tv', resume?: PendingTvResume | true) => void;
  onOpenSeason: (season: number, title: string, autoPlayEpisode?: number) => void;
  onOpenAnime: (id: number) => void;
  onOpenAnimeEpisode: (index: number, title: string) => void;
  onOpenAnimeEpisodes: (title: string) => void;
  onPlayEpisode: (index: number, title: string) => void;
}

// Home Row Types
export interface HomeRowConfig {
  id: string;
  title: string;
  path: string;
}

// Toast Types
export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastConfig {
  icon: string;
  accent: string;
}

import type { DomRefs, ViewCallbacks } from '../types.js'

// Shared references across view modules
export let dom: Partial<DomRefs> = {}
export let onShowView: ViewCallbacks['onShowView']
export let onOpenDetail: ViewCallbacks['onOpenDetail']
export let onOpenCategory: ViewCallbacks['onOpenCategory']
export let onOpenSeason: ViewCallbacks['onOpenSeason']
export let onPlayEpisode: ViewCallbacks['onPlayEpisode']
export let onOpenAnime: ViewCallbacks['onOpenAnime']
export let onOpenAnimeEpisode: ViewCallbacks['onOpenAnimeEpisode']
export let onOpenAnimeEpisodes: ViewCallbacks['onOpenAnimeEpisodes']

export function initViewContext(domRefs: DomRefs, callbacks: ViewCallbacks): void {
  dom = domRefs
  onShowView = callbacks.onShowView
  onOpenDetail = callbacks.onOpenDetail
  onOpenCategory = callbacks.onOpenCategory
  onOpenSeason = callbacks.onOpenSeason
  onPlayEpisode = callbacks.onPlayEpisode
  onOpenAnime = callbacks.onOpenAnime
  onOpenAnimeEpisode = callbacks.onOpenAnimeEpisode
  onOpenAnimeEpisodes = callbacks.onOpenAnimeEpisodes
}

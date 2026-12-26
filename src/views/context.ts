import type { ViewCallbacks } from '../types.js'

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

export function collectDom() {
  return {
    homeRows: byId('homeRows'),
    categoryTitle: byId('categoryTitle'),
    categoryGrid: byId('categoryGrid'),
    categoryStatus: byId('categoryStatus'),
    categoryMore: byId<HTMLButtonElement>('categoryMore'),
    categorySentinel: byId('categorySentinel'),
    hero: byId('hero'),
    searchInput: byId<HTMLInputElement>('searchInput'),
    clearBtn: byId<HTMLButtonElement>('clearBtn'),
    searchResults: byId('searchResults'),
    resultsGrid: byId('resultsGrid'),
    resultsTitle: byId('resultsTitle'),
    resultsCount: byId('resultsCount'),
    loadMore: byId('loadMore'),
    loadMoreBtn: byId<HTMLButtonElement>('loadMoreBtn'),
    favsGrid: byId('favsGrid'),
    detailContent: byId('detailContent'),
    episodesTitle: byId('episodesTitle'),
    episodesContent: byId('episodesContent'),
    playerTitle: byId('playerTitle'),
    playerFrame: byId<HTMLIFrameElement>('playerFrame'),
    prevEpBtn: byId<HTMLButtonElement>('prevEp'),
    nextEpBtn: byId<HTMLButtonElement>('nextEp'),
    serverSelect: byId<HTMLSelectElement>('serverSelect'),
    playerBackText: byId('playerBackText'),
  }
}

export type DomRefs = ReturnType<typeof collectDom>
export let dom: DomRefs
export let actions: ViewCallbacks

export function initViewContext(elements: DomRefs, callbacks: ViewCallbacks): void {
  dom = elements
  actions = callbacks
}

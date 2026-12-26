import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Search only needs unambiguous movie IDs, never the full episode ranges.
// Derive the small JSON module from the same source in dev, tests and production.
export const movieIndex: Plugin = {
  name: 'anime-movie-index',
  resolveId(id) {
    if (id === 'virtual:anime-movies') return '\0animeMovies.js'
  },
  async load(id) {
    if (id !== '\0animeMovies.js') return
    const path = resolve('src/anime-tmdb.json')
    this.addWatchFile(path)
    const source = await readFile(path, 'utf8')
    const entries: Record<string, [number, number | null][]> = JSON.parse(source)
    const films: Record<string, number> = {}
    for (const [key, segments] of Object.entries(entries)) {
      if (segments.length === 1 && segments[0]?.[1] === null) films[key] = segments[0][0]
    }
    return 'export default ' + JSON.stringify(films)
  },
}

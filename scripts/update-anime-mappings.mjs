// Build a small AniList -> TMDB index from AniBridge v3. See public/anibridge-LICENSE.txt.
import { readFile, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'

const release = 'https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json'
async function download() {
  const response = await fetch(release, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`AniBridge returned HTTP ${response.status}`)
  return response.json()
}

function range(text) {
  const match = /^(\d+)(?:-(\d*))?$/.exec(text)
  assert(match, `Invalid episode range: ${text}`)
  const start = Number(match[1])
  // "3" is a single episode, "3-" continues from episode 3 onwards.
  const end = match[2] === '' ? Infinity : Number(match[2] ?? start)
  assert(start > 0 && start <= end)
  return [start, end]
}

const data = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')) : await download()
const index = {}
let skipped = 0
for (const [source, targets] of Object.entries(data)) {
  const aniId = /^anilist:([1-9]\d*)$/.exec(source)?.[1]
  if (!aniId) continue
  for (const [descriptor, ranges] of Object.entries(targets)) {
    const movie = /^tmdb_movie:([1-9]\d*)$/.exec(descriptor)
    const show = /^tmdb_show:([1-9]\d*):s(\d+)$/.exec(descriptor)
    if (!movie && !show) continue
    const id = Number((movie ?? show)[1])
    const season = show ? Number(show[2]) : null
    for (const [from, to] of Object.entries(ranges)) {
      // One AniList episode must identify one complete TMDB episode or film.
      if (to.includes('|')) {
        skipped++
        continue
      }
      const [first, last] = range(from)
      let cursor = first
      const segments = []
      for (const part of to.split(',')) {
        const [start, end] = range(part)
        const through = cursor + (end - start)
        segments.push([id, season, cursor, through === Infinity ? null : through, start])
        cursor = through + 1
      }
      if (cursor !== last + 1) {
        skipped++
        continue
      }
      index[aniId] ??= []
      index[aniId].push(...segments)
    }
  }
}

const lines = Object.entries(index).map(([id, rows]) => `"${id}":${JSON.stringify(rows)}`)
assert(lines.length > 8000, 'Incomplete or incompatible AniBridge data')
await writeFile(new URL('../src/anime-tmdb.json', import.meta.url), '{\n' + lines.join(',\n') + '\n}\n')
console.log(`Mapped ${lines.length} AniList entries, skipped ${skipped} non-equivalent ranges`)

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = resolve(process.argv[2] || 'dist')
const origin = new URL('https://build.local')
const KiB = 1024
// Per-resource gzip totals, with headroom for planned catalog improvements.
const budget = { HTML: 8 * KiB, 'Initial JS': 30 * KiB, 'Initial CSS': 12 * KiB }
const format = value => `${(value / KiB).toFixed(2)} KiB`
const sources = { HTML: new Set(['index.html']), 'Initial JS': new Set(), 'Initial CSS': new Set() }
const html = await readFile(resolve(root, 'index.html'), 'utf8')

function localPath(value) {
  if (!value) return null
  const url = new URL(value, origin)
  if (url.origin !== origin.origin || url.protocol !== 'https:') return null
  return url.pathname.slice(1)
}

// Match Vite's generated script and link tags; count a module once if linked twice.
for (const tag of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
  const attributes = Object.fromEntries(
    [...tag[0].matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
      .map(([, name, double, single, bare]) => [name.toLowerCase(), double ?? single ?? bare]),
  )
  const rel = (attributes.rel || '').toLowerCase().split(/\s+/)
  const source = localPath(attributes[tag[1].toLowerCase() === 'script' ? 'src' : 'href'])
  if (!source) continue
  if (tag[1].toLowerCase() === 'script' || rel.includes('modulepreload') ||
      (rel.includes('preload') && attributes.as === 'script')) {
    sources['Initial JS'].add(source)
  }
  if (rel.includes('stylesheet') || (rel.includes('preload') && attributes.as === 'style')) {
    sources['Initial CSS'].add(source)
  }
}

for (const [kind, files] of Object.entries(sources)) {
  if (!files.size) throw new Error(`No ${kind} entries in generated index.html; review the budget selector.`)
  let raw = 0
  let gzip = 0
  for (const file of files) {
    const data = await readFile(resolve(root, file))
    raw += data.length
    gzip += gzipSync(data).length
  }
  console.log(`${kind.padEnd(11)} ${format(raw)} raw / ${format(gzip)} gzip (limit: ${format(budget[kind])} gzip; ${files.size} file(s))`)
  if (gzip > budget[kind]) {
    console.error(`${kind} exceeded its gzip budget. Review the added bytes before raising the limit.`)
    process.exitCode = 1
  }
}

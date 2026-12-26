# KIROSHI OPTICS — See the Unseen

Browse movies and TV series from [TMDB](https://www.themoviedb.org/) and anime from [AniList](https://anilist.co/). Kiroshi Optics is a browser-based catalog built with TypeScript 6 and Vite 8. It uses third-party embeds for playback.

[Live demo](https://kiroshi.vercel.app) · [Report an issue](https://github.com/Daves26/KIROSHI-OPTICS/issues)

## Run locally

Use Node.js 22.12+ and npm. The CI workflow uses Node.js 22.

```sh
git clone https://github.com/Daves26/KIROSHI-OPTICS.git
cd KIROSHI-OPTICS
npm ci
```

Create `.env` in the project root using [.env.example](.env.example) as a template. Copy your **API Read Access Token** from [TMDB API settings](https://www.themoviedb.org/settings/api).

```dotenv
VITE_TMDB_ACCESS_TOKEN=your_read_access_token
```

Run `npm run dev` and open the local URL printed by Vite. Restart the server after changing the token. Keep `.env` out of Git. Vite embeds `VITE_*` values in the browser bundle, so visitors can inspect them.

## Using the catalog

- **Discover** movies, series and anime in the featured carousel and category rows. Open a category with **View more**. The carousel respects reduced-motion preferences. Categories support automatic loading and a manual **Load more** button.
- **Search** both catalogs at once. Format and year filters apply to loaded results and travel with the URL. Movies explicitly linked between TMDB and AniList occupy one result slot, including across pages and retries; their corresponding Movie and Anime variants remain available through filters. If a provider fails, retry it while keeping the other results.
- **Browse episodes** by season or episode number. Specials appear separately when available. For ongoing anime, the announced season length is distinguished from aired episodes; upcoming episodes are not offered as available. Long lists display up to 48 episodes at a time.
- **Watchlist** supports local search, sorting by title or date added, and undo after removal. The browser stores the list, history and preferences locally. If the watchlist cannot be read, it shows a retry message rather than overwriting the saved list. Invalid entries are kept in storage while readable titles remain usable. Clearing site data removes them.
- **Continue Watching** reopens a movie or episode. Hiding a card keeps its progress. To erase it, select **Delete progress** in the notification and confirm.

### Navigation

| Shortcut | Action |
| --- | --- |
| `/` | Focus search |
| `Enter` | Submit the current search immediately |
| `Esc` | Clear or exit search, or return to the previous view |
| `G` | Return home |
| `←` / `→` | Move between available episodes when the page has keyboard focus |

An embedded player may handle its own keyboard commands.

Back restores the specific card that opened the detail, including when the same title appears in multiple home rows. The keyboard skip link focuses the main content without replacing the catalog route.

Share a view by copying its URL. Examples include `#/category/popular-movies`, `#/search/naruto?format=anime&year=2002`, `#/movie/550/play`, `#/tv/46260/season/1/episode/3` and `#/anime/20/episodes`. A watchlist link opens the recipient’s own local list.

### Playback and availability

Cinezo is the default source. Use **Reload source** or choose another compatible provider if the video is unavailable. Kiroshi remembers explicit source choices. Automatic fallbacks preserve that preference.

When Cinezo reports an error, the app tries 111Movies for movies and TV or VidRift for anime. After ten seconds without playback updates, it offers a manual alternative. VidRift uses the local AniList-to-TMDB episode index. If a lookup times out or cannot establish a unique match, the app tries VidEasy.

All sources record the selected title or episode locally. Cinezo can also report elapsed time, duration and completion. Exact progress and automatic seeking depend on the provider. An embedded page can load even when the video is unavailable.

## Development and deployment

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run typecheck` | Check TypeScript without emitting files |
| `npm test` | Run Vitest in watch mode during local development |
| `npm run test:run` | Run the test suite once |
| `npm run test:coverage` | Generate a coverage report |
| `npm run build` | Build the site and PWA assets in `dist/` |
| `npm run preview` | Serve the latest production build locally |
| `node scripts/check-build-budget.mjs` | Check the initial bundle after building |

For static hosting, set `VITE_TMDB_ACCESS_TOKEN` in the build environment, run `npm ci` and `npm run build`, then publish `dist/`. The service worker stores the app, local fonts and up to 120 recently requested TMDB images. Fresh catalog data and external playback require network access.

The home page starts loading a featured title as soon as either catalog responds, without waiting for the other. On slow connections and with data saver enabled, it shows the first title while its image loads, fetches smaller posters near the viewport and limits carousel preloading. Direct links skip home page requests. Mixed searches use a compact movie index derived from the episode data at build time. Only episode mapping loads the full index.

[GitHub Actions](.github/workflows/ci.yml) checks types, tests, the production build and the initial bundle on pushes and pull requests. The [budget check](scripts/check-build-budget.mjs) sums gzip estimates for the HTML and directly referenced local scripts, module preloads and stylesheets. CI builds with a synthetic token to measure the full catalog rather than the missing-token error screen; it never uses a real account for this check. Limits are 8 KiB for HTML, 30 KiB for JavaScript and 12 KiB for CSS. Deferred chunks, images, font files and API responses are excluded.

### Optional browser tests

After installing npm dependencies, run the [catalog smoke test](scripts/catalog-smoke.py) with Python and Playwright.

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/catalog-smoke.py
```

Pass `--chromium /path/to/chromium` to use an installed browser. The script builds a temporary copy with a fake token and local responses. It checks navigation, search, watchlist persistence and deferred home requests on desktop and mobile. It skips the service worker and video playback.

### Refresh the anime episode index

The generated [episode index](src/anime-tmdb.json) is committed to the repository. Normal builds do not need to fetch mappings. To refresh from [AniBridge v3](https://github.com/anibridge/anibridge-mappings/releases/tag/v3), run the following from the project root.

```sh
node scripts/update-anime-mappings.mjs
git diff --stat -- src/anime-tmdb.json
npm run test:run
```

The [generator](scripts/update-anime-mappings.mjs) also accepts a local `mappings.min.json` path as its first argument. Each AniList ID maps to rows of `[tmdbId, season, firstAniListEpisode, lastAniListEpisode, firstTmdbEpisode]`. A null season means a movie, season zero means specials and a null last episode means an open range. The generator splits non-contiguous ranges and skips mappings that require merging or splitting episodes. Include the [AniBridge MIT notice](public/anibridge-LICENSE.txt) when distributing the index.

Created by [Daves26](https://github.com/Daves26).

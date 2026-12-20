# Build and catalog checks

## Anime episode index

Run `node scripts/update-anime-mappings.mjs` to refresh `src/anime-tmdb.json` from the [AniBridge v3 release](https://github.com/anibridge/anibridge-mappings/releases/tag/v3). To use a downloaded copy, pass the path to `mappings.min.json` as the first argument. The generated index is checked in so normal builds work without contacting GitHub. After refreshing it, review the diff and run `npm run test:run`.

Each AniList ID maps to rows of `[tmdbId, season, firstAniListEpisode, lastAniListEpisode, firstTmdbEpisode]`. A null season identifies a movie, season zero holds specials and a null final episode marks an open range. The generator splits non-contiguous targets and skips intervals where episode lengths differ or multiple episodes would need splitting or merging. Keep the upstream [MIT notice](../public/anibridge-LICENSE.txt) with the distributed index.

## Initial-load bundle budget

```sh
npm run build
node scripts/check-build-budget.mjs
```

The same check runs after the build in GitHub Actions on pushes and pull requests. It sums each unique **local file directly referenced by `dist/index.html`**: the HTML itself, scripts and module preloads, and stylesheets. It reports both raw bytes and the sum of per-file gzip estimates. The limits are **8 KiB HTML, 30 KiB JavaScript and 12 KiB CSS** (gzip); the baseline is about 4, 21 and 7.4 KiB, respectively. The headroom permits normal feature growth without hiding a meaningful regression. If a budget is exceeded, check why the initial page needs those bytes before changing the threshold.

The estimate is not a production measurement: actual hosting may use another compression format or browser caches. API results, remote fonts and images, deferred resources, and service-worker runtime downloads aren't counted. The directly referenced service-worker registration script is counted.

## Browser smoke test for catalog navigation

```sh
npm ci
python -m pip install playwright
python -m playwright install chromium
python scripts/catalog-smoke.py
```

Optionally pass `--chromium /path/to/chromium` to use an already installed browser. The smoke test compiles the app into a temporary folder with a fake token, then matches API calls and images to local responses. It exercises Home → detail → Home, search across both catalogs, and watchlist save, reload and remove with desktop and mobile viewports. It blocks external requests, disables the service worker, and never starts the player. Run it separately from the regular CI workflow; it requires Python and Chromium.

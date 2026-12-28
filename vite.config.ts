import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { movieIndex } from './scripts/movie-index'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },

  plugins: [
    movieIndex,
    {
      name: 'font-licenses',
      generateBundle() {
        for (const font of ['outfit', 'plus-jakarta-sans']) {
          const source = readFileSync(resolve('node_modules/@fontsource-variable', font, 'LICENSE'))
          this.emitFile({ type: 'asset', fileName: 'assets/' + font + '-LICENSE.txt', source })
        }
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // app.ts schedules installation after the initial render.
      manifest: {
        name: 'KIROSHI OPTICS',
        short_name: 'KIROSHI',
        description: 'See the Unseen - Movie & Series Catalog',
        theme_color: '#06050d',
        background_color: '#06050d',
        start_url: '/',
        display: 'standalone',
        icons: [
          { src: '/icons/kiroshi_zen_logo.svg', sizes: 'any', type: 'image/svg+xml' }
        ]
      },
      workbox: {
        // Manual registration disables vite-plugin-pwa's autoUpdate defaults.
        clientsClaim: true,
        skipWaiting: true,
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // Keep both indexes out of the first download.
        globIgnores: ['**/animeMapping-*.js', '**/*animeMovies-*.js'],
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/assets\/(?:animeMapping|_?animeMovies)-[\w-]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'anime-mapping', expiration: { maxEntries: 4 } }
          },
          {
            urlPattern: /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tmdb-images',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 120, maxAgeSeconds: 7 * 86400, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/s4\.anilist\.co\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'anilist-images',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 80, maxAgeSeconds: 7 * 86400, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/api\.themoviedb\.org\//,
            handler: 'NetworkFirst',
            options: { cacheName: 'tmdb', networkTimeoutSeconds: 2, expiration: { maxEntries: 100, maxAgeSeconds: 86400 } }
          }
        ]
      }
    })
  ],

  build: {
    // Target modern browsers (smaller bundle)
    target: 'es2020',

    // Enable source maps for debugging
    sourcemap: false, // Set to true for debugging

    // Minification with terser
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true, // Remove console.log in production
        drop_debugger: true,
        pure_funcs: ['console.log'],
      },
    },

    // Chunk size warning limit
    chunkSizeWarningLimit: 1000,

    // CSS code splitting
    cssCodeSplit: true,

    // Assets inline limit (smaller assets inlined)
    assetsInlineLimit: 4096, // 4KB

    // Report compressed size
    reportCompressedSize: true,

  },

  // Optimize dependencies
  optimizeDeps: {
    include: [],
    exclude: [],
  },

  // Server configuration
  server: {
    // Enable HTTPS for testing service workers
    https: false,
    port: 3000,
    open: true,
  },

  // Preview configuration
  preview: {
    port: 4173,
    open: true,
  },
})

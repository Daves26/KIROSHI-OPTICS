import { defineConfig } from 'vitest/config'
import { movieIndex } from './scripts/movie-index'
import { resolve } from 'path'

export default defineConfig({
  plugins: [movieIndex],
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    setupFiles: [],
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
})

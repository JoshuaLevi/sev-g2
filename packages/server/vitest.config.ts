import { defineConfig } from 'vitest/config'

// A stray postcss.config.mjs in ~/Downloads breaks Vite; an empty inline config stops the lookup.
export default defineConfig({ css: { postcss: { plugins: [] } }, test: { include: ['test/**/*.test.ts'] } })

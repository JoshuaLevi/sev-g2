import { defineConfig, type Plugin } from 'vite'
import { PHONE_CSS } from './src/phone/style'

/** The marker in index.html that becomes the phone page's <style>. */
export const STYLE_MARKER = '<!-- sev:style -->'

/** Puts the Hi-vis CSS (shared/style.ts + src/phone/style.ts) into index.html, so the page is styled before any script runs. */
export function sevStyle(): Plugin {
  return {
    name: 'sev-style',
    transformIndexHtml(html) {
      if (!html.includes(STYLE_MARKER)) throw new Error(`index.html has no ${STYLE_MARKER}`)
      return html.replace(STYLE_MARKER, `<style>\n${PHONE_CSS}</style>`)
    },
  }
}

// A stray postcss.config.mjs in ~/Downloads breaks Vite; an empty inline config stops the lookup.
export default defineConfig({
  plugins: [sevStyle()],
  server: { host: true, port: 5196, strictPort: true },
  build: { target: 'esnext' },
  css: { postcss: { plugins: [] } },
})

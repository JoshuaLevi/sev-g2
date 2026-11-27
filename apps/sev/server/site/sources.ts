// Every file the website serves besides its HTML, by public path, and the file in apps/sev it
// comes from. npm run site:assets (scripts/site-assets.ts) embeds them in assets.gen.ts, because
// the Vercel function is one bundle without a file system of its own; test/style.test.ts fails
// when the two differ. The fonts are the phone page's own (public/fonts, which Vite serves at the
// same paths); the lens frames are the real captures in docs/screens (server/site/frames.ts); the
// social card, the touch icon and the phone page capture come from npm run site:images.
import { FRAMES } from './frames'

export const SITE_SOURCES: Readonly<Record<string, string>> = {
  '/favicon.svg': 'site/favicon.svg',
  '/apple-touch-icon.png': 'site/apple-touch-icon.png',
  '/og.png': 'site/og.png',
  '/phone/setup.webp': 'site/phone-setup.webp',
  '/fonts/barlow-latin-400-normal.woff2': 'public/fonts/barlow-latin-400-normal.woff2',
  '/fonts/barlow-latin-600-normal.woff2': 'public/fonts/barlow-latin-600-normal.woff2',
  '/fonts/barlow-condensed-latin-600-normal.woff2': 'public/fonts/barlow-condensed-latin-600-normal.woff2',
  '/fonts/barlow-condensed-latin-700-normal.woff2': 'public/fonts/barlow-condensed-latin-700-normal.woff2',
  '/fonts/LICENSE-barlow.txt': 'public/fonts/LICENSE-barlow.txt',
  '/fonts/LICENSE-barlow-condensed.txt': 'public/fonts/LICENSE-barlow-condensed.txt',
  ...Object.fromEntries(Object.values(FRAMES).map((f) => [`/lens/${f.name}.png`, f.file])),
}

const TYPES: Readonly<Record<string, string>> = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' }

/** The Content-Type for a source file, by its extension. */
export function contentType(file: string): string {
  const type = TYPES[file.slice(file.lastIndexOf('.') + 1)]
  if (!type) throw new Error(`no content type for ${file}`)
  return type
}

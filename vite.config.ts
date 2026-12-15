import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * BASE_PATH is where the site is served from: "/" locally or on a custom domain, "/open-sim/" on
 * GitHub Pages (the deploy workflow passes it in). It always ends up with slashes on both sides.
 */
function base() {
  const raw = (process.env.BASE_PATH ?? '/').trim()
  const b = `/${raw.replace(/^\/+|\/+$/g, '')}/`
  return b === '//' ? '/' : b
}

/**
 * SITE_URL is the public address, e.g. https://adimail.github.io/open-sim (the deploy workflow
 * passes it in). Link previews need absolute URLs, so index.html says %SITE_URL% and this fills it
 * in. Without it (local builds) the default is the GitHub Pages address.
 */
const SITE_URL = (process.env.SITE_URL || 'https://adimail.github.io/open-sim').replace(/\/+$/, '')

const siteUrl = (): Plugin => ({
  name: 'site-url',
  transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL),
})

export default defineConfig({
  base: base(),
  plugins: [react(), tailwindcss(), siteUrl()],
  build: {
    // three.js alone is ~600 kB; it is one deliberate dependency, not a sign of bloat
    chunkSizeWarningLimit: 1200,
  },
})

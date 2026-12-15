import { defineConfig } from 'vite'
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

export default defineConfig({
  base: base(),
  plugins: [react(), tailwindcss()],
  build: {
    // three.js alone is ~600 kB; it is one deliberate dependency, not a sign of bloat
    chunkSizeWarningLimit: 1200,
  },
})

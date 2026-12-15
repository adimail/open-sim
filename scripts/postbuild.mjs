// Run after `vite build`. Makes dist/ ready for any static host, GitHub Pages included:
//   - every client route gets its own index.html, so a direct visit or a reload returns 200
//   - 404.html is the app too, so an unknown path still renders (as the landing page)
//   - .nojekyll stops GitHub Pages from running Jekyll and hiding files that start with "_"
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Keep in step with ROUTES in src/lib/router.tsx. */
const ROUTES = ['/how-it-works']

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const index = join(dist, 'index.html')
if (!existsSync(index)) {
  console.error('postbuild: dist/index.html is missing; run vite build first')
  process.exit(1)
}

for (const r of ROUTES) {
  const dir = join(dist, r.replace(/^\/+/, ''))
  mkdirSync(dir, { recursive: true })
  copyFileSync(index, join(dir, 'index.html'))
}
copyFileSync(index, join(dist, '404.html'))
writeFileSync(join(dist, '.nojekyll'), '')

console.log(`postbuild: ${ROUTES.length} route page(s), 404.html and .nojekyll written to dist/`)

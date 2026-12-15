// Run after `vite build`. Makes dist/ ready for any static host, GitHub Pages included:
//   - every client route gets its own index.html, so a direct visit or a reload returns 200,
//     with its own address in the canonical link and og:url
//   - 404.html is the app too, so an unknown path still renders (as the landing page)
//   - .nojekyll stops GitHub Pages from running Jekyll and hiding files that start with "_"
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

const html = readFileSync(index, 'utf8')
for (const r of ROUTES) {
  const dir = join(dist, r.replace(/^\/+/, ''))
  mkdirSync(dir, { recursive: true })
  // the home page's address is "<site>/"; this route's is "<site>/how-it-works"
  const own = html.replace(/(<link rel="canonical" href="|<meta property="og:url" content=")([^"]*?)\/"/g, `$1$2${r}"`)
  writeFileSync(join(dir, 'index.html'), own)
}
copyFileSync(index, join(dist, '404.html'))
writeFileSync(join(dist, '.nojekyll'), '')

console.log(`postbuild: ${ROUTES.length} route page(s), 404.html and .nojekyll written to dist/`)

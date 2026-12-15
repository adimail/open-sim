# Open SIM · website

The website for [Open SIM](https://github.com/adimail/open-sim). This branch, `web`, holds only
the frontend; the firmware and Pi code live on `master`, and the site never goes there.

```
bun install
bun dev                 # http://localhost:5173
bun run build           # static site in dist/, served from /
bun run build:pages     # the same, served from /open-sim/ (as on GitHub Pages)
bun run preview         # serve dist/ locally
bun run typecheck
```

**Stack:** Vite · React · TypeScript · Tailwind v4 · three.js · GSAP ScrollTrigger · Lenis.

## Deploying

Every push to `web` builds the site and publishes it on GitHub Pages
(`.github/workflows/deploy-site.yml`). Pull requests into `web` are built as a check, not deployed.
The workflow can also be run by hand from the Actions tab.

One-time setup in the GitHub repo settings:

1. **Pages → Build and deployment → Source:** GitHub Actions. Not "Deploy from a branch": that
   publishes the raw source of `web`, whose `index.html` points at `src/main.tsx`, and the page
   comes up blank with 404s for `main.tsx` and `site.webmanifest`.
2. **Environments → github-pages → Deployment branches:** add `web` (by default only the default
   branch, `master`, may deploy).

The site is then live at `https://adimail.github.io/open-sim/`. With a custom domain it is served
from `/` instead; the workflow reads which from the Pages settings, so nothing in the code changes.

### How the build fits any host

- `BASE_PATH` (default `/`) sets Vite's `base`. Every file in `public/` and every page link goes
  through `src/lib/paths.ts`, so no path is hard-coded to the domain root.
- `scripts/postbuild.mjs` runs after `vite build`: it gives `/how-it-works` its own `index.html`
  (a direct visit or reload returns 200), copies the app to `404.html`, and writes `.nojekyll`.
  A new client route needs adding there as well as in `src/lib/router.tsx`.

## Layout

Two pages: the landing page (`/`, ten scroll chapters) and the whitepaper (`/how-it-works`).

| Path | What |
|---|---|
| `src/lib/content.ts` | Every fact and line of copy, plus image credits |
| `src/lib/scroll.ts`, `router.tsx`, `paths.ts` | Lenis + ScrollTrigger; a two-route router; base-aware paths |
| `src/three/StagField.tsx` | The hero: the stag poster as particles, torn apart and rebuilt as a SIM card |
| `src/landing/` | The chapters, in page order: Hero, BlackBox, Breach, Layers, Lens, Reel, Answer, Proof, Roadmap, Finale |
| `src/components/` | Shared pieces: Thermal squares, Halftone, Slices, Shatter, Type effects, Intro, Cursor, Nav, Footer (the stag mascot) |
| `src/whitepaper/` | The long read, its diagrams and tables |
| `public/img/` | Photos (Wikimedia Commons, credited in the footer), the stag poster and mascot |

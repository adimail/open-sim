# Open SIM · website

The landing page for [Open SIM](https://github.com/adimail/open-sim) (firmware and Pi code live on `master`).

```
bun install
bun dev          # http://localhost:5173
bun run build    # static site in dist/
```

**Stack:** Vite · React · TypeScript · Tailwind v4 · three.js (React Three Fiber) · GSAP ScrollTrigger · Lenis · Motion.

Two pages: the landing page (`/`, four sections) and the whitepaper (`/how-it-works`).

| Path | What |
|---|---|
| `src/lib/content.ts` | Every fact and line of copy on both pages, in one place |
| `src/lib/scroll.ts`, `src/lib/router.tsx` | Lenis + ScrollTrigger; a two-route client router |
| `src/three/SimMorph.tsx` | 001: one particle cloud that morphs SIM card → sealed box → opened layers → key core → shield |
| `src/landing/` | Story (001), Industries with animated use-case scenes (002), Proof (003) |
| `src/components/OpenSimMark.tsx` | 004, the page end: "OPEN SIM" in particles that fly out of a SIM card |
| `src/components/Nav.tsx` | Header with the 001 — 004 section counter and the Learn menu |
| `src/whitepaper/` | The long read, its diagrams and tables |

Static hosting must serve `index.html` for `/how-it-works` (SPA fallback).

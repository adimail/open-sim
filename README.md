# Open SIM · website

The landing page for [Open SIM](https://github.com/adimail/open-sim) (firmware and Pi code live on `master`).

```
bun install
bun dev          # http://localhost:5173
bun run build    # static site in dist/
```

**Stack:** Vite · React · TypeScript · Tailwind v4 · three.js (React Three Fiber) · GSAP ScrollTrigger · Lenis · Motion.

| Path | What |
|---|---|
| `src/lib/content.ts` | Every fact and number on the page, in one place |
| `src/lib/scroll.ts` | Lenis + ScrollTrigger, and the fog → ink theme switch |
| `src/three/Monument.tsx` | Hero: a SIM card of ~60k points that blows apart on scroll |
| `src/sections/` | One file per section: Hero, Problem, Stack (exploded chip), System, Handshake, Verdicts, Lifecycle, Usage, Proof, Footer |
| `src/components/` | Nav (with the SQN / replay counter), Reveal, Scramble, Oled (a real 128×64 1-bit render) |

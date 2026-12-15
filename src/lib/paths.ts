// The site may be served from a sub-path (GitHub Pages serves this repo at /open-sim/) or from a
// domain root. Vite's `base` (set from BASE_PATH at build time) decides; everything that names a
// file in public/ or a page goes through here, so no path is hard-coded to the root.

/** The base the site is served under, always with a trailing slash: "/" or "/open-sim/". */
export const BASE = import.meta.env.BASE_URL

/** A file in public/, e.g. asset('img/die.jpg') → "/open-sim/img/die.jpg". */
export const asset = (p: string) => BASE + p.replace(/^\/+/, '')

/** A site path ("/how-it-works#sim") with the base in front, for hrefs and history. */
export const withBase = (to: string) => (to.startsWith('/') ? BASE.replace(/\/$/, '') + to : to)

/** The page path with the base taken off, so routes compare as "/" and "/how-it-works". */
export function stripBase(pathname: string) {
  const b = BASE.replace(/\/$/, '')
  const p = b && pathname.startsWith(b) ? pathname.slice(b.length) : pathname
  return p.replace(/\/+$/, '') || '/'
}

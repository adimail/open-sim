// One smooth-scroll engine for the whole site: Lenis drives the scroll, GSAP's ticker drives Lenis,
// and ScrollTrigger reads Lenis' position.
import Lenis from 'lenis'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)
// phones resize the viewport as the address bar shows and hides; ignore that
ScrollTrigger.config({ ignoreMobileResize: true })

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Desktop: Lenis already smooths, so scrubs follow it exactly. Touch: a short catch-up hides jitter. */
export const SCRUB: true | number = window.matchMedia('(pointer: coarse)').matches ? 0.2 : true

let lenis: Lenis | null = null

export function startScroll() {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  if (!reducedMotion && !lenis) {
    lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1, touchMultiplier: 1, syncTouch: false, autoRaf: false })
    lenis.on('scroll', ScrollTrigger.update)
    gsap.ticker.add(t => lenis?.raf(t * 1000))
    // a stall (a page's code mounting, a tab coming back) counts as one frame, not a jump to the end
    gsap.ticker.lagSmoothing(250, 33)
  }
}

/** Hold the page still (a menu is open over it), or let it go again. */
export function lockScroll(on: boolean) {
  if (lenis) { if (on) lenis.stop(); else lenis.start() }
  document.documentElement.style.overflow = on ? 'hidden' : ''
}

/** Jump to the top at once: used when the route changes. */
export function resetScroll() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true })
  window.scrollTo(0, 0)
}

/** Leaves quickly and lands softly, so a jump feels launched, not dragged. */
const easeInOutExpo = (t: number) =>
  t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2

export function scrollTo(target: string | number, offset = 0) {
  const el = typeof target === 'string' ? document.querySelector(target) : null
  const y = (typeof target === 'number' ? target : (el?.getBoundingClientRect().top ?? 0) + window.scrollY) + offset
  const duration = Math.min(1.9, Math.max(0.9, 0.7 + Math.abs(y - window.scrollY) / 6000))
  if (lenis) lenis.scrollTo(y, { duration, easing: easeInOutExpo, force: true })
  else window.scrollTo({ top: y, behavior: 'smooth' })
}

export { gsap, ScrollTrigger }

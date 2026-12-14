// One smooth-scroll engine for the whole page: Lenis drives the scroll, GSAP's ticker drives Lenis,
// and ScrollTrigger reads Lenis' position. Also switches the page theme as themed sections pass.
import Lenis from 'lenis'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)
// phones resize the viewport as the address bar shows and hides; ignore that
ScrollTrigger.config({ ignoreMobileResize: true })

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Desktop: Lenis already smooths, so scrubs follow it exactly. Touch: a short catch-up hides jitter. */
export const SCRUB: true | number = window.matchMedia('(pointer: coarse)').matches ? 0.2 : true

/** Fired after the finale fills the screen and the page jumps back to the top. */
export const LOOP_EVENT = 'opensim:loop'

let lenis: Lenis | null = null

export function startScroll() {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  window.scrollTo(0, 0)
  if (!reducedMotion && !lenis) {
    // wheel gets Lenis' glide at 1:1 travel; touch keeps the phone's own momentum
    lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1, touchMultiplier: 1, syncTouch: false, autoRaf: false })
    lenis.on('scroll', ScrollTrigger.update)
    gsap.ticker.add(t => lenis?.raf(t * 1000))
    gsap.ticker.lagSmoothing(0)
  }

  // Each [data-theme] section owns the page colour while it covers the middle of the screen.
  document.querySelectorAll<HTMLElement>('[data-theme]').forEach(el => {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 50%',
      end: 'bottom 50%',
      onToggle: s => { if (s.isActive) document.documentElement.dataset.theme = el.dataset.theme },
    })
  })
}

/** Leaves quickly and lands softly, so a jump feels launched, not dragged. */
const easeInOutExpo = (t: number) =>
  t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2

export function scrollTo(target: string | number) {
  const y = typeof target === 'number' ? target : (document.querySelector(target)?.getBoundingClientRect().top ?? 0) + window.scrollY
  const duration = Math.min(1.9, Math.max(0.9, 0.7 + Math.abs(y - window.scrollY) / 6000))
  if (lenis) lenis.scrollTo(y, { duration, easing: easeInOutExpo, force: true })
  else window.scrollTo({ top: y, behavior: 'smooth' })
}

/**
 * The finale card has grown into the hero's fog: jump to the top without a visible rewind.
 * Scrubbed tweens are completed at once so nothing plays backwards.
 */
export function loopToTop() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true })
  else window.scrollTo(0, 0)
  ScrollTrigger.getScrollFunc(window)(0)
  ScrollTrigger.update()
  for (const st of ScrollTrigger.getAll()) {
    const scrub = st.getTween()
    if (scrub) scrub.progress(1)
  }
  window.dispatchEvent(new Event(LOOP_EVENT))
}

export { gsap, ScrollTrigger }

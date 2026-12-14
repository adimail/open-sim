// One smooth-scroll engine for the whole page: Lenis drives the scroll, GSAP's ticker drives Lenis,
// and ScrollTrigger reads Lenis' position. Also switches the page theme as themed sections pass.
import Lenis from 'lenis'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

let lenis: Lenis | null = null

export function startScroll() {
  if (lenis) return lenis
  lenis = new Lenis({ duration: 1.15, smoothWheel: !reducedMotion })
  lenis.on('scroll', ScrollTrigger.update)
  gsap.ticker.add(t => lenis?.raf(t * 1000))
  gsap.ticker.lagSmoothing(0)

  // Each [data-theme] section owns the page colour while it covers the middle of the screen.
  document.querySelectorAll<HTMLElement>('[data-theme]').forEach(el => {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 50%',
      end: 'bottom 50%',
      onToggle: s => { if (s.isActive) document.documentElement.dataset.theme = el.dataset.theme },
    })
  })
  return lenis
}

export function scrollTo(target: string | number) {
  lenis?.scrollTo(target, { duration: 1.6 })
}

export { gsap, ScrollTrigger }

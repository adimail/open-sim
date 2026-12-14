import { lazy, Suspense, useLayoutEffect, useRef } from 'react'
import { gsap, LOOP_EVENT, reducedMotion, scrollTo } from '../lib/scroll'
import { REPO } from '../lib/content'
import { RollText } from '../components/RollText'
import { Words } from '../components/Words'
import './hero.css'

const Monument = lazy(() => import('../three/Monument').then(m => ({ default: m.Monument })))

/**
 * Pinned for two screens. First screen: the monument and the promise.
 * As you scroll, the monument blows apart and the problem takes its place.
 */
export function Hero() {
  const root = useRef<HTMLElement>(null)
  const progress = useRef(0)

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      gsap.timeline({
        scrollTrigger: {
          trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: true,
          onUpdate: s => { progress.current = reducedMotion ? 0 : s.progress },
        },
      })
        .to('.hero-a', { opacity: 0, y: -60, ease: 'none', duration: 0.35 }, 0.05)
        .fromTo('.hero-b', { opacity: 0, y: 60 }, { opacity: 1, y: 0, ease: 'none', duration: 0.3 }, 0.45)

    }, root)
    const enter = () => {
      if (reducedMotion) return
      gsap.fromTo('.hero-a .split-inner', { yPercent: 115 }, { yPercent: 0, duration: 1.4, ease: 'expo.out', stagger: 0.1, delay: 0.2 })
      gsap.fromTo('.hero-fade', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 1.2, ease: 'expo.out', stagger: 0.08, delay: 0.7 })
    }
    enter()
    window.addEventListener(LOOP_EVENT, enter)
    return () => { ctx.revert(); window.removeEventListener(LOOP_EVENT, enter) }
  }, [])

  return (
    <section id="top" ref={root} className="hero" data-theme="fog">
      <div className="hero-sticky">
        <div className="hero-mist fog-sky" />
        <div className="hero-canvas">
          <Suspense fallback={null}><Monument progress={progress} /></Suspense>
        </div>

        <header className="hero-top">
          <div className="wordmark serif">Open SIM</div>
          <div className="eyebrow hero-fade">Baochip-1x · 3GPP Milenage · Rust on Xous</div>
        </header>

        <div className="hero-a">
          <h1 className="h-xl">
            <span className="split-line"><span className="split-inner">The SIM you</span></span>
            <span className="split-line"><span className="split-inner">can <em>see inside.</em></span></span>
          </h1>
          <div className="hero-foot">
            <p className="lede hero-fade">
              A SIM card whose code, key handling and chip design anyone can inspect.
              Built for the people who run their own private 4G/5G networks.
            </p>
            <div className="hero-cta hero-fade">
              <button className="btn btn-solid group" onClick={() => scrollTo('#stack')}><RollText text="Open it up ↓" /></button>
              <a className="btn group" href={REPO} target="_blank" rel="noreferrer"><RollText text="Source ↗" /></a>
            </div>
          </div>
          <div className="hero-caption mono hero-fade">FIG. 00 · ONE SIM CARD, 60,000 POINTS · KI_FP 7d2ed9</div>
        </div>

        <div className="hero-b">
          <p className="eyebrow"><b>●</b> The problem</p>
          <Words className="h-l" trigger=".hero" start="top -60%" end="top -110%"
            parts={['Every phone proves who it is with a secret key, locked in a chip', ['nobody can inspect.', 'italic text-signal']]} />
        </div>
      </div>
    </section>
  )
}

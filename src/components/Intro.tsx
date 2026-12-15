import { useLayoutEffect, useRef, useState } from 'react'
import { gsap, reducedMotion } from '../lib/scroll'
import { introFinished } from '../lib/intro'
import { isPageReady, PAGE_READY } from '../lib/ready'

const BARS = 9

/**
 * The curtain: a count to 100 while the stencil wordmark stutters into place, then the screen
 * tears away in horizontal bars, alternate ones sliding left and right. At 100 it holds until the
 * landing page (its own download) has mounted, so it never opens onto an empty page.
 */
export function Intro() {
  const root = useRef<HTMLDivElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const [gone, setGone] = useState(reducedMotion)

  useLayoutEffect(() => {
    if (reducedMotion) { introFinished(); return }
    document.documentElement.style.overflow = 'hidden'
    const n = { v: 0 }
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => { setGone(true) },
      })
      tl.to(n, {
        v: 100, duration: 1.7, ease: 'power2.inOut',
        onUpdate: () => { if (count.current) count.current.textContent = String(Math.round(n.v)).padStart(3, '0') },
      }, 0)
        .from('.intro-letter', { opacity: 0, duration: 0.01, stagger: { each: 0.09, from: 'random' } }, 0.1)
        // the word judders: slices of it jump sideways a few times
        .to('.intro-glitch', { x: () => (Math.random() - 0.5) * 80, duration: 0.06, repeat: 7, yoyo: true, ease: 'steps(1)', stagger: 0.02 }, 0.5)
        .set('.intro-glitch', { x: 0 })
        .addPause(1.75, () => {
          const go = () => gsap.delayedCall(0, () => tl.resume())
          if (isPageReady()) go(); else window.addEventListener(PAGE_READY, go, { once: true })
        })
        .to('.intro-meta', { opacity: 0, duration: 0.2 }, 1.8)
        .add(() => { document.documentElement.style.overflow = ''; introFinished() }, 1.9)
        .to('.intro-bar', { xPercent: i => (i % 2 ? 102 : -102), duration: 0.9, ease: 'expo.inOut', stagger: 0.035 }, 1.85)
        .to('.intro-word', { opacity: 0, duration: 0.15 }, 1.9)
    }, root)
    return () => { ctx.revert(); document.documentElement.style.overflow = '' }
  }, [])

  if (gone) return null
  return (
    <div ref={root} className="fixed inset-0 z-[100] pointer-events-auto" aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <div key={i} className="intro-bar absolute left-0 right-0 bg-paper" style={{ top: `${(i / BARS) * 100}%`, height: `calc(${100 / BARS}% + 1px)` }} />
      ))}
      <div className="intro-word absolute inset-0 grid place-items-center">
        <div className="relative stencil font-[800] text-[clamp(72px,16vw,260px)] leading-[0.8] tracking-[-0.01em]">
          {['OPEN', ' ', 'SIM'].map((w, k) => (
            <span key={k} className="intro-glitch inline-block">
              {Array.from(w).map((c, i) => <span key={i} className="intro-letter inline-block">{c}</span>)}
            </span>
          ))}
        </div>
      </div>
      {/* nothing else on the curtain: the word, and the count */}
      <div className="intro-meta absolute left-[var(--pad)] right-[var(--pad)] bottom-[5svh] flex justify-end items-end label">
        <span className="text-[clamp(28px,4vw,56px)] leading-none tracking-[-0.04em]"><span ref={count}>000</span></span>
      </div>
    </div>
  )
}

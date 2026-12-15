import { useLayoutEffect, useRef } from 'react'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Link, ROUTES } from '../lib/router'
import { REPO } from '../lib/content'
import { RollText } from '../components/RollText'

/** "NO BLACK BOX", spelled with a few glyphs swapped, as the reference does with "F€$Y€". */
const SWAP: Record<string, string> = { O: '0', A: '∆', C: '¢', B: 'ß' }
const LINE = 'NO BLACK BOX'

/**
 * Chapter 10. The paper goes dark, as the reference ends: a stamped label in a black box, then one
 * grey sentence with a redaction bar under it, and the two ways in.
 */
export function Finale() {
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      // ink closes in from the edges
      gsap.fromTo('.fn-cover', { clipPath: 'inset(0% 50% 0% 50%)' }, {
        clipPath: 'inset(0% 0% 0% 0%)', ease: 'none',
        scrollTrigger: { trigger: root.current, start: 'top bottom', end: 'top 20%', scrub: SCRUB },
      })
      const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: 'top 60%', end: 'bottom bottom', scrub: SCRUB } })
      tl.from('.fn-label', { scaleX: 0, duration: 0.2, ease: 'expo.out' }, 0)
        .from('.fn-label .ch', { opacity: 0, duration: 0.01, stagger: { each: 0.02, from: 'random' } }, 0.1)
        .to('.fn-label .fn-swap', { color: '#a6ff4d', duration: 0.05, stagger: 0.03 }, 0.3)
        .from('.fn-say .ch-line', { opacity: 0, y: 30, duration: 0.1, stagger: 0.05 }, 0.3)
        .fromTo('.fn-bar', { scaleX: 0 }, { scaleX: 1, duration: 0.15 }, 0.5)
        .from('.fn-cta', { opacity: 0, y: 20, duration: 0.1, stagger: 0.05 }, 0.6)
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="end" className="relative min-h-[130svh] text-bone">
      <div className="fn-cover absolute inset-0 bg-ink grit" />
      <div className="relative min-h-[130svh] flex flex-col items-center justify-center gap-[7svh] px-[var(--pad)] text-center">
        <div className="fn-label bg-bone text-ink px-[2.4vw] py-[0.6vw] origin-left">
          <span className="stencil font-[800] text-[clamp(44px,7vw,128px)] leading-[0.95] tracking-[0.02em]">
            {Array.from(LINE).map((c, i) => <span key={i} className={`ch ${SWAP[c] && i % 3 !== 1 ? 'fn-swap' : ''}`}>{SWAP[c] && i % 3 !== 1 ? SWAP[c] : c}</span>)}
          </span>
        </div>
        <div className="fn-say">
          <p className="grot font-[500] text-[clamp(30px,4.6vw,84px)] leading-[1.02] tracking-[0.02em] text-bone/75">
            <span className="ch-line block">D0N'T TRU$T.</span>
            <span className="ch-line block">CH€CK.</span>
          </p>
          <span className="fn-bar block mx-auto mt-5 h-[6px] w-[min(240px,40vw)] bg-bone/80 origin-left" />
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link to={ROUTES.paper} className="fn-cta btn btn-ghost-dark group"><RollText text="Read the whitepaper" /><span aria-hidden>→</span></Link>
          <a href={REPO} target="_blank" rel="noreferrer" className="fn-cta btn btn-ghost-dark group"><RollText text="Open the repo" /><span aria-hidden>↗</span></a>
        </div>
      </div>
    </section>
  )
}

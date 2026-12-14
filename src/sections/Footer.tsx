import { useLayoutEffect, useRef } from 'react'
import { REPO } from '../lib/content'
import { RollText } from '../components/RollText'
import { gsap, loopToTop, reducedMotion, SCRUB } from '../lib/scroll'

/** Viewports of scroll while the finale is held: part, hold, grow. */
const HOLD = 2.8
const RADIUS = 14
const SIZE = 'text-[clamp(2rem,6.4vw,6.4rem)]'

/**
 * The end, which is also the beginning. The statement parts, a card of the hero's fog grows in
 * the gap until it fills the screen, and the page jumps back to the top. Seeing the page again
 * is a replay, so the nav's SQN check flags it, just as the chip would.
 */
export function Footer() {
  const wrap = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const st = stage.current!
    const gapW = () => Math.min(352, Math.max(112, window.innerWidth * 0.21))
    const gapScale = () => gapW() / st.clientWidth
    const gapRadius = () => RADIUS / gapScale()

    const ctx = gsap.context(() => {
      if (reducedMotion) {
        gsap.set('[data-gap]', { width: gapW })
        gsap.set('[data-card]', { scale: gapScale, borderRadius: gapRadius })
        return
      }
      gsap.fromTo('[data-line]', { y: 60, opacity: 0 }, {
        y: 0, opacity: 1, stagger: 0.08, ease: 'power2.out',
        scrollTrigger: { trigger: wrap.current, start: 'top 75%', end: 'top 10%', scrub: SCRUB },
      })

      let looping = false
      gsap.timeline({
        defaults: { ease: 'power2.inOut' },
        scrollTrigger: {
          trigger: wrap.current, start: 'top top', end: () => `+=${st.clientHeight * HOLD}`,
          scrub: SCRUB, invalidateOnRefresh: true,
          onUpdate: self => {
            if (self.progress < 0.5) looping = false
            if (!looping && self.progress > 0.985 && self.direction > 0) {
              looping = true
              requestAnimationFrame(loopToTop)
            }
          },
        },
      })
        // 1. the halves part and the card grows in step with the gap
        .fromTo('[data-gap]', { width: 0 }, { width: gapW, duration: 1.4 }, 0)
        .fromTo('[data-card]', { scale: 0, borderRadius: gapRadius }, { scale: gapScale, borderRadius: gapRadius, duration: 1.4 }, 0)
        // 2. a beat to read it, then the card keeps growing until it is the hero's fog
        .to('[data-left]', { x: () => -window.innerWidth * 0.3, opacity: 0, duration: 1.8 }, 1.9)
        .to('[data-right]', { x: () => window.innerWidth * 0.3, opacity: 0, duration: 1.8 }, 1.9)
        .to('[data-meta]', { opacity: 0, duration: 0.8 }, 1.9)
        .to('[data-card]', { scale: 1, borderRadius: 0, duration: 1.9 }, 1.9)
        .to('[data-card-label]', { opacity: 0, duration: 0.6 }, 2.6)
        .to({}, { duration: 0.35 })
    }, st)
    return () => ctx.revert()
  }, [])

  return (
    <footer ref={wrap} id="end" data-theme="ink" className="relative" style={{ height: `${(1 + HOLD) * 100}svh` }}>
      <div ref={stage} className="sticky top-0 h-dvh w-full overflow-hidden bg-[#050506] text-white">
        <div data-meta className="absolute top-0 inset-x-0 z-10 flex justify-between gap-6 px-[var(--pad)] py-7 eyebrow">
          <span>Open SIM · CrossBar Dabao Open Hardware hackathon</span>
          <a href={REPO} target="_blank" rel="noreferrer" className="group text-white"><RollText text="Read every line ↗" /></a>
        </div>

        <div className="relative z-10 flex h-full items-center justify-center px-4">
          <h2 className="sr-only">Don't trust the SIM. Check it.</h2>
          <div data-left className="flex flex-1 justify-end">
            <p data-line aria-hidden="true" className={`text-right font-serif ${SIZE} leading-[0.96] tracking-[-0.03em]`}>
              Don't trust<br />the SIM.
            </p>
          </div>
          <div data-gap className={`mx-[0.25em] w-0 shrink-0 font-serif ${SIZE}`} />
          <div data-right className="flex flex-1 justify-start">
            <p data-line aria-hidden="true" className={`font-serif ${SIZE} leading-[0.96] tracking-[-0.03em]`}>
              <em className="text-signal">Check</em><br /><em className="text-signal">it.</em>
            </p>
          </div>
        </div>

        <div data-meta className="absolute bottom-24 inset-x-0 z-10 grid md:grid-cols-3 gap-4 px-[var(--pad)] font-mono text-[11px] text-white/45">
          <span>Rust on Xous · Python on the Pi · AES-128 Milenage</span>
          <span className="md:text-center">3GPP TS 31.102 · 33.102 · 35.206 · 35.208</span>
          <span className="md:text-right">Prior art: onomondo-uicc · SIMtrace2 · esp32-euicc</span>
        </div>

        {/* becomes the hero's fog; once it fills the screen the page loops to the top */}
        <div data-card aria-hidden="true" className="fog-sky pointer-events-none absolute inset-0 z-40 origin-center overflow-hidden will-change-transform grid place-items-center" style={{ transform: 'scale(0)' }}>
          <div data-card-label className="text-center text-ink">
            <div className="font-serif text-[clamp(64px,18vw,240px)] leading-none">↺</div>
            <div className="font-mono text-[clamp(14px,3.4vw,40px)] tracking-[0.1em]">SQN TOO OLD</div>
          </div>
        </div>
      </div>
    </footer>
  )
}

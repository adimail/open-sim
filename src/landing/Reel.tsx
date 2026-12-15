import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { VERDICTS } from '../lib/content'
import { gsap, reducedMotion, ScrollTrigger, SCRUB } from '../lib/scroll'
import { Slices } from '../components/Slices'
import { Thermal } from '../components/Thermal'
import { Oled } from '../components/Oled'
import { Chars, Scramble } from '../components/Type'
import { asset } from '../lib/paths'

/** Marbled ink: turbulence banded into black, grey, red and paper, drifting slowly. */
function Marble({ id }: { id: string }) {
  // the drift re-renders a full-card turbulence filter every frame: only while it can be seen
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const el = svg.current
    if (!el || reducedMotion) return
    el.pauseAnimations()
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.unpauseAnimations(); else el.pauseAnimations() })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <svg ref={svg} className="absolute inset-0 w-full h-full" preserveAspectRatio="none" aria-hidden="true">
      <filter id={id} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves="3" seed="4">
          {!reducedMotion && <animate attributeName="baseFrequency" dur="26s" values="0.006 0.011;0.009 0.006;0.006 0.011" repeatCount="indefinite" />}
        </feTurbulence>
        <feColorMatrix type="matrix" values="0 0 0 9 -4.2  0 0 0 9 -4.2  0 0 0 9 -4.2  0 0 0 0 1" />
        <feComponentTransfer>
          <feFuncR type="discrete" tableValues="0.05 0.05 0.89 0.95 0.05 0.75 0.95" />
          <feFuncG type="discrete" tableValues="0.05 0.05 0.15 0.95 0.05 0.74 0.95" />
          <feFuncB type="discrete" tableValues="0.06 0.06 0.17 0.93 0.06 0.72 0.93" />
        </feComponentTransfer>
      </filter>
      <rect width="100%" height="100%" filter={`url(#${id})`} />
    </svg>
  )
}

/**
 * Chapter 5. The scroll turns sideways: a reel of collage cards for what the chip does, each
 * card skewing with the speed of the scroll, loud words drifting past at their own pace.
 */
export function Reel() {
  const root = useRef<HTMLElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [v, setV] = useState(0)

  useEffect(() => {
    if (reducedMotion) return
    const t = window.setInterval(() => setV(x => (x + 1) % VERDICTS.length), 1900)
    return () => clearInterval(t)
  }, [])

  useLayoutEffect(() => {
    const mm = gsap.matchMedia()
    mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
      const dist = () => track.current!.scrollWidth - innerWidth
      const skew = gsap.quickTo('.rl-card', 'skewX', { duration: 0.5, ease: 'power3' })
      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB, invalidateOnRefresh: true,
          onUpdate: s => skew(gsap.utils.clamp(-5, 5, s.getVelocity() / -500)),
        },
      })
      tl.to(track.current, { x: () => -dist(), duration: 1 }, 0)
        .to('.rl-float-a', { x: () => -innerWidth * 0.8, duration: 1 }, 0)
        .to('.rl-float-b', { x: () => innerWidth * 0.5, duration: 1 }, 0)
        .fromTo('.rl-waves', { ['--g' as string]: 1 }, { ['--g' as string]: 0, duration: 0.15 }, 0)
        .fromTo('.rl-tower', { ['--g' as string]: 0 }, { ['--g' as string]: 1, duration: 0.12, yoyo: true, repeat: 1 }, 0.42)
        .fromTo('.rl-replay .ch', { y: 0 }, { y: (i: number) => [0, -40, 30, -60, 20, -30][i % 6], rotation: (i: number) => (i % 2 ? 8 : -6), duration: 0.18, stagger: 0.01 }, 0.55)
        .fromTo('.rl-photo-inner', { xPercent: -8 }, { xPercent: 8, duration: 1 }, 0)
      const settle = () => skew(0)
      ScrollTrigger.addEventListener('scrollEnd', settle)
      return () => ScrollTrigger.removeEventListener('scrollEnd', settle)
    })
    return () => mm.revert()
  }, [])


  const card = 'rl-card relative shrink-0 h-[68svh] md:h-[72svh] overflow-hidden will-change-transform'
  return (
    <section ref={root} id="reel" className="relative md:h-[400svh]">
      <div className="md:sticky top-0 md:h-[100svh] md:overflow-hidden flex flex-col justify-center py-[12svh] md:py-0">
        <span className="rl-float-a absolute top-[9svh] left-[40vw] loud loud-xl text-ink/10 whitespace-nowrap pointer-events-none max-md:hidden" aria-hidden="true">REFUSED REFUSED</span>
        <span className="rl-float-b absolute bottom-[3svh] right-[30vw] loud loud-l loud-narrow text-ink/10 whitespace-nowrap pointer-events-none max-md:hidden" aria-hidden="true">BLOCKED · 98 62 · BLOCKED</span>

        <div ref={track} className="flex flex-col md:flex-row md:items-center gap-[5vw] md:gap-[4vw] px-[var(--pad)] md:pl-[var(--pad)] md:pr-[12vw] md:w-max">
          {/* intro card */}
          <div className="shrink-0 md:w-[30vw] flex flex-col gap-6">
            <Scramble as="span" className="label text-mute" text="005 — WHAT IT DOES" />
            <h2 className="loud loud-l loud-narrow">Born inside.<br />Refuses <span className="serif normal-case font-normal tracking-normal">fakes.</span></h2>
            <p className="body-m">Before it answers anything, the SIM checks that the network is genuine and the request is new. Impostors are turned away on the chip itself.</p>
            <span className="label flex items-center gap-3 max-md:hidden">Keep scrolling <span aria-hidden>→</span></span>
          </div>

          {/* KEY over water */}
          <div className={`${card} w-full md:w-[48vw] bg-ink`}>
            <Slices src={asset('img/waves.jpg')} n={18} seed={2} spread={520} className="rl-waves absolute inset-0 photo-dark" style={{ ['--g' as string]: 0 }} />
            <span className="absolute right-[6%] bottom-[8%] stencil font-[900] text-[clamp(90px,13vw,240px)] leading-[0.8] text-paper mix-blend-difference">KEY</span>
            <div className="absolute left-[6%] top-[7%] max-w-[26ch] text-bone">
              <span className="label text-acid">01 · Born inside</span>
              <p className="aside-l mt-3">The key is born in the chip.</p>
              <p className="mono text-[12px] mt-3 text-bone/75">The SIM makes its own secret from real hardware randomness. Only a sealed copy ever leaves. No factory ever sees it.</p>
            </div>
          </div>

          {/* marbled: fake towers */}
          <div className={`${card} w-full md:w-[44vw] bg-ink`}>
            <Marble id="rl-marble" />
            <div className="absolute left-[12%] right-[10%] top-[14%] bottom-[14%] bg-ink text-bone p-[2.4vw] flex flex-col justify-between">
              <span className="serif text-[clamp(16px,1.3vw,22px)] self-end">Refusal no. 98 62</span>
              <p className="grot font-[500] text-[clamp(34px,3.6vw,64px)] leading-[0.98] tracking-[-0.03em]">Fake<br />towers get<br />nothing. <span className="text-signal">—</span></p>
              <span className="serif text-[clamp(16px,1.3vw,22px)]">Checked on the chip &nbsp;·&nbsp; every time <span className="inline-block w-2.5 h-2.5 rounded-full bg-bone align-middle ml-2" /></span>
            </div>
          </div>

          {/* the disguised tower */}
          <div className={`${card} w-full md:w-[30vw] bg-paper`}>
            <div className="rl-photo-inner absolute inset-[-6%]">
              <Slices src={asset('img/tower.jpg')} n={20} seed={13} spread={260} className="rl-tower absolute inset-0 photo" style={{ ['--g' as string]: 0 }} />
            </div>
            <div className="absolute left-[8%] top-[8%] bg-signal text-bone stencil font-[800] text-[clamp(40px,5vw,96px)] leading-[0.85] px-3 pt-1 -rotate-6">FAKE</div>
            <div className="absolute left-[8%] bottom-[7%] right-[8%] bg-paper p-4">
              <span className="label">02 · Fake network</span>
              <p className="mono text-[12px] mt-2 text-ink-2">A tower that can't prove it holds the key gets a two-byte answer: 98 62. Nothing else.</p>
            </div>
          </div>

          {/* replay: letters off their baseline */}
          <div className={`${card} w-full md:w-[46vw] bg-bone border border-ink flex flex-col justify-center items-center gap-10`}>
            <Chars text="REPLAY" className="rl-replay loud loud-xl block" />
            <div className="text-center max-w-[36ch]">
              <span className="label">03 · Old messages</span>
              <p className="aside-m mt-2">A recorded challenge, sent again, gets nothing.</p>
              <p className="mono text-[12px] mt-3 text-ink-2">The sequence number must be newer than the newest it has seen. Otherwise: DC · AUTS.</p>
            </div>
            <Thermal className="absolute right-[5%] top-[6%] w-[11%] aspect-square" hot={[0, 1]} heat={0.9} seed={51} />
            <Thermal className="absolute left-[6%] bottom-[8%] w-[7%] aspect-square" hot={[1, 0]} heat={0.6} seed={52} />
          </div>

          {/* the chip's own screen */}
          <div className={`${card} w-full md:w-[36vw] bg-ink text-bone flex flex-col justify-between p-[2.4vw]`}>
            <div className="flex justify-between items-start">
              <span className="label text-acid">04 · Its own verdict</span>
              <span className="label flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-acid animate-pulse" />Live</span>
            </div>
            <div className="grid place-items-center">
              <Oled lines={VERDICTS[v].lines} tone={VERDICTS[v].tone} />
            </div>
            <div>
              <p className="aside-l">{VERDICTS[v].label}.</p>
              <p className="mono text-[12px] mt-2 text-bone/70">The chip draws its verdict on its own screen. The network can't make the SIM say it passed.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

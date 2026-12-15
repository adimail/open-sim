import { useLayoutEffect, useMemo, useRef } from 'react'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Halftone, type HalftoneCtl } from '../components/Halftone'
import { Scramble } from '../components/Type'
import { seeded } from '../lib/noise'
import { asset } from '../lib/paths'

/**
 * Chapter 2, after the reference's opening: a halftone earth glitches in, swells into a solid
 * disc of ink with broken mono type inside, then shrinks to the hub of a compass whose thermal
 * needle swings as you scroll. "Nobody outside the maker can look inside."
 */
export function BlackBox() {
  const root = useRef<HTMLElement>(null)
  const ctl = useRef<HalftoneCtl>({ appear: reducedMotion ? 1 : 0, glitch: 0, swell: 0 })

  // the dotted arc on the compass: dense at one end, thinning out, like a spray of grain
  const arc = useMemo(() => {
    const r = seeded(11), out: { x: number; y: number; s: number }[] = []
    for (let i = 0; i < 900; i++) {
      const t = Math.pow(r(), 0.7)
      const a = -0.35 * Math.PI + t * 0.95 * Math.PI
      const rad = 168 + (r() - 0.5) * 34 * (1 - t * 0.6) + r() * 22
      if (r() > 1 - t * 0.45) continue
      out.push({ x: 200 + Math.cos(a) * rad, y: 200 + Math.sin(a) * rad, s: 0.6 + r() * 1.6 * (1 - t * 0.5) })
    }
    return out
  }, [])

  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB } })
      tl
        // the cropped word slides across the top the whole time
        .fromTo('.bb-word', { xPercent: 8 }, { xPercent: -38, duration: 1 }, 0)
        // the earth arrives torn, then knits together
        .fromTo(ctl.current, { appear: 0, glitch: 1 }, { appear: 1, glitch: 0, duration: 0.2, ease: 'power2.out' }, 0)
        .from('.bb-intro', { opacity: 0, x: -30, duration: 0.08 }, 0.08)
        // it fills to a solid disc, and the type appears inside
        .to(ctl.current, { swell: 1, duration: 0.12, ease: 'power2.in' }, 0.28)
        .to('.bb-earth', { scale: 0.86, duration: 0.12 }, 0.28)
        .from('.bb-disc-text .ch-line', { opacity: 0, x: (i: number) => (i % 2 ? 40 : -40), duration: 0.06, stagger: 0.015 }, 0.38)
        .to(ctl.current, { glitch: 0.5, duration: 0.03, yoyo: true, repeat: 1 }, 0.46)
        // a short tear, then the disc collapses to the compass hub
        .to('.bb-disc-text', { opacity: 0, duration: 0.04 }, 0.52)
        .to('.bb-intro', { opacity: 0, duration: 0.05 }, 0.5)
        .to('.bb-earth', { scale: 0.09, duration: 0.1, ease: 'power3.in' }, 0.54)
        .to(ctl.current, { glitch: 0.8, duration: 0.05 }, 0.54)
        .to('.bb-earth', { opacity: 0, duration: 0.02 }, 0.64)
        .fromTo('.bb-compass', { scale: 0.2, opacity: 0, rotation: -40 }, { scale: 1, opacity: 1, rotation: 0, duration: 0.12, ease: 'expo.out' }, 0.6)
        // the grid and the dots are ~1000 SVG nodes: tween their opacity attribute, which GSAP can
        // read without forcing a style pass per node (a CSS tween reads each one's computed style)
        .fromTo('.bb-grid rect', { attr: { opacity: 0 } }, { attr: { opacity: 1 }, duration: 0.01, stagger: { each: 0.0006, from: 'center' } }, 0.6)
        .fromTo('.bb-ring', { rotation: 0 }, { rotation: 140, duration: 0.4, transformOrigin: '50% 50%' }, 0.6)
        .fromTo('.bb-ring-2', { rotation: 0 }, { rotation: -90, duration: 0.4, transformOrigin: '50% 50%' }, 0.6)
        .fromTo('.bb-needle', { rotation: -120 }, { rotation: 26, duration: 0.3, ease: 'power1.inOut', transformOrigin: '50% 50%' }, 0.62)
        .fromTo('.bb-arc circle', { attr: { opacity: 0 } }, { attr: { opacity: 1 }, duration: 0.01, stagger: { each: 0.00012, from: 'start' } }, 0.64)
        .from('.bb-claim .ch-line', { yPercent: 110, duration: 0.08, stagger: 0.02, ease: 'power3.out' }, 0.7)
        .from('.bb-tag', { opacity: 0, duration: 0.04, stagger: 0.02 }, 0.72)
        .to({}, { duration: 0.02 }, 0.98)
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="black-box" className="relative" style={{ height: reducedMotion ? 'auto' : '420svh' }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        {/* a word wider than the screen, sliding across under the header, whole from top to bottom */}
        <div className="bb-word absolute left-0 top-[calc(64px+3svh)] loud loud-xl leading-[0.9] whitespace-nowrap text-ink/90 pointer-events-none select-none" aria-hidden="true">
          BLACK BOX · BLACK BOX
        </div>

        {/* phones and portrait tablets: under the earth, not across it (it leaves before the claim arrives there) */}
        <div className="bb-intro absolute left-[var(--pad)] right-[var(--pad)] bottom-[8svh] lg:right-auto lg:bottom-auto lg:top-[34svh] max-w-[30ch] z-10">
          <Scramble as="p" className="label block text-mute mb-4" text="002 — THE BLACK BOX" />
          <p className="body-m">
            Robots, trackers, meters and monitors all prove who they are with a SIM. A handful of companies make SIM chips, and their designs are secret.
          </p>
        </div>

        {/* the earth, which becomes a disc of ink */}
        <div className="absolute inset-0 grid place-items-center">
          <div className="bb-earth relative w-[min(66vmin,620px)] aspect-square lg:translate-x-[8vw]">
            <Halftone src={asset('img/earth.png')} ctl={ctl} cell={8} className="absolute inset-0 w-full h-full" />
            <div className="bb-disc-text absolute inset-0 grid place-items-center pointer-events-none">
              <p className="mono font-bold text-bone text-[clamp(20px,3.4vmin,40px)] leading-[1.15] whitespace-pre">
                {['    A hand-', 'ful of ma-', '    kers', '  hold the', '     keys.'].map((l, i) => <span key={i} className="ch-line block">{l}</span>)}
              </p>
            </div>
          </div>
        </div>

        {/* the compass */}
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="bb-compass relative w-[min(78vmin,700px)] aspect-square opacity-0 lg:translate-x-[8vw]">
            <svg viewBox="0 0 400 400" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden="true">
              <defs>
                <clipPath id="bb-clip"><circle cx="200" cy="200" r="150" /></clipPath>
                <linearGradient id="bb-needle" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#4e2bd0" /><stop offset="0.35" stopColor="#d22fb0" /><stop offset="0.6" stopColor="#ff7a2a" /><stop offset="1" stopColor="#a6ff4d" />
                </linearGradient>
              </defs>
              <g className="bb-grid" clipPath="url(#bb-clip)">
                {Array.from({ length: 18 * 18 }, (_, i) => {
                  const x = 38 + (i % 18) * 18, y = 38 + Math.floor(i / 18) * 18
                  return <rect key={i} x={x} y={y} width="18" height="18" fill="none" stroke="rgba(14,14,14,0.55)" strokeWidth="0.6" />
                })}
              </g>
              <circle cx="200" cy="200" r="150" fill="none" stroke="#0e0e0e" strokeWidth="0.8" />
              <g className="bb-ring">
                <circle cx="200" cy="200" r="104" fill="rgba(221,220,217,0.85)" stroke="#0e0e0e" strokeWidth="2.4" strokeDasharray="120 14 40 10" />
                {Array.from({ length: 12 }, (_, i) => {
                  const a = (i / 12) * Math.PI * 2
                  return <line key={i} x1={200 + Math.cos(a) * 88} y1={200 + Math.sin(a) * 88} x2={200 + Math.cos(a) * 96} y2={200 + Math.sin(a) * 96} stroke="#0e0e0e" strokeWidth="1.2" />
                })}
              </g>
              <g className="bb-ring-2">
                <circle cx="200" cy="200" r="74" fill="none" stroke="#0e0e0e" strokeWidth="0.8" strokeDasharray="2 5" />
                <text x="232" y="152" fontSize="7" fontFamily="Space Mono" fill="#0e0e0e" transform="rotate(38 232 152)">NE 45°</text>
                <path d="M200 120 l4 7 h-8 z M280 200 l-7 4 v-8 z" fill="#0e0e0e" />
              </g>
              <g className="bb-arc">
                {arc.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.s} fill="#0e0e0e" />)}
              </g>
              <g className="bb-needle">
                <line x1="200" y1="200" x2="200" y2="372" stroke="url(#bb-needle)" strokeWidth="3" />
              </g>
              <circle cx="200" cy="200" r="21" fill="#0e0e0e" />
            </svg>
            <span className="stag-mark absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[5.5%] text-bone" />
            <span className="bb-tag coord absolute left-[2%] bottom-[4%]">KEY ORIGIN: UNKNOWN</span>
            <span className="bb-tag coord absolute right-[-2%] top-[8%] [writing-mode:vertical-rl]">VENDOR: CLASSIFIED</span>
            <span className="bb-tag coord absolute left-[8%] top-[6%]">DESIGN: UNDER NDA</span>
          </div>
        </div>

        <div className="bb-claim absolute left-[var(--pad)] bottom-[8svh] z-10">
          <p className="loud loud-l loud-narrow">
            {['Nobody', 'outside the', 'maker can', 'look inside.'].map((l, i) => <span key={i} className="mask-line"><span className="ch-line mask-inner">{l}</span></span>)}
          </p>
        </div>
      </div>
    </section>
  )
}

import { useLayoutEffect, useRef } from 'react'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Slices } from '../components/Slices'
import { Shatter } from '../components/Shatter'
import { Thermal } from '../components/Thermal'
import { Scramble } from '../components/Type'
import { asset } from '../lib/paths'

/** One word, broken the way the reference breaks "participation". */
const BROKEN = ['se', 'cret', 'sec.', 'ret', 'se  c', '  ret', 'secr', '   et', 's e c', 'r e t', 'se', 'cr  et']

/**
 * Chapter 3. A collage page (serif and grotesk, two glitched photos, a word that keeps breaking)
 * tells the 2015 story. Then a black band drops, a stencil word sits across its edge, and the word
 * shatters into shards.
 */
export function Breach() {
  const root = useRef<HTMLElement>(null)
  const shatter = useRef({ p: 0 })

  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB } })
      tl
        // the collage assembles: cells wipe in from alternating sides
        .from('.br-cell', { clipPath: (i: number) => (i % 2 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)'), duration: 0.1, stagger: 0.025, ease: 'power3.out' }, 0)
        .fromTo('.br-tower', { ['--g' as string]: 1 }, { ['--g' as string]: 0, duration: 0.12, ease: 'power2.out' }, 0.04)
        .fromTo('.br-die', { ['--g' as string]: -1 }, { ['--g' as string]: 0, duration: 0.12, ease: 'power2.out' }, 0.08)
        .fromTo('.br-col-a', { yPercent: 0 }, { yPercent: -40, duration: 0.45 }, 0)
        .fromTo('.br-col-b', { yPercent: -40 }, { yPercent: 0, duration: 0.45 }, 0)
        .from('.br-check', { strokeDashoffset: 60, duration: 0.06 }, 0.12)
        .to('.br-check', { opacity: 0, duration: 0.01 }, 0.26)
        .from('.br-cross path', { strokeDashoffset: 80, duration: 0.05, stagger: 0.02 }, 0.27)
        .to('.br-tower', { ['--g' as string]: 1.4, duration: 0.05 }, 0.3)
        .to('.br-tower', { ['--g' as string]: 0, duration: 0.04 }, 0.35)
        // the band drops, the collage leaves
        .to('.br-collage', { yPercent: -18, opacity: 0, duration: 0.1, ease: 'power2.in' }, 0.4)
        .fromTo('.br-band', { scaleY: 0 }, { scaleY: 1, duration: 0.1, ease: 'expo.out' }, 0.44)
        .fromTo('.br-word', { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.08, ease: 'power3.out' }, 0.48)
        .from('.br-meta', { opacity: 0, duration: 0.04, stagger: 0.02 }, 0.52)
        // and breaks
        .to(shatter.current, { p: 1, duration: 0.3, ease: 'power1.in' }, 0.64)
        .to('.br-meta', { opacity: 0, duration: 0.04 }, 0.7)
        .from('.br-after .mask-inner', { yPercent: 110, duration: 0.08, stagger: 0.03, ease: 'power3.out' }, 0.82)
        .to({}, { duration: 0.02 }, 0.98)
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="breach" className="relative" style={{ height: reducedMotion ? 'auto' : '240svh' }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden bg-paper">
        {/* ---------------- the collage ---------------- */}
        <div className="br-collage absolute inset-0 px-[var(--pad)] pt-[14svh] pb-[6svh] grid grid-cols-12 grid-rows-6 gap-0">
          <div className="br-cell col-span-12 md:col-span-4 row-span-2 md:row-span-3 flex flex-col justify-center items-center md:items-end text-center md:text-right pr-0 md:pr-[3vw] border-b md:border-b-0 md:border-r border-line">
            <span className="aside-xl">The</span>
            <span className="loud loud-l leading-[0.9]">price</span>
            <span className="aside-xl md:pr-[1vw]">of</span>
          </div>
          <div className="br-cell hidden md:block col-span-4 row-span-3 relative overflow-hidden border-r border-line">
            <Slices src={asset('img/tower.jpg')} n={16} seed={4} spread={380} className="br-tower absolute inset-0 photo" style={{ ['--g' as string]: 0 }} />
            <span className="coord absolute left-3 bottom-3 bg-paper px-1">TOWER 0471 · DISGUISED</span>
          </div>
          <div className="br-cell col-span-12 md:col-span-4 row-span-4 md:row-span-6 relative overflow-hidden">
            <div className="br-col-a absolute left-[8%] top-0 flex flex-col gap-[2vh] loud-narrow">
              {[...BROKEN, ...BROKEN].map((w, i) => <span key={i} className={`whitespace-pre ${i % 3 === 1 ? 'aside-l' : 'grot text-[clamp(22px,2.6vw,44px)] font-medium tracking-[-0.03em] leading-none'}`}>{w}</span>)}
            </div>
            <div className="br-col-b absolute right-[10%] top-0 flex flex-col gap-[6vh] label">
              {Array.from({ length: 22 }, (_, i) => <span key={i}>{i % 3 ? '##' : '## ##'}</span>)}
            </div>
          </div>
          <div className="br-cell hidden md:grid col-span-4 row-span-3 place-items-center border-t border-r border-line relative">
            <svg viewBox="0 0 120 120" className="w-[42%]" aria-hidden="true">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(14,14,14,0.4)" strokeWidth="0.8" />
              <path className="br-check" d="M38 62 L54 76 L84 44" fill="none" stroke="#0e0e0e" strokeWidth="2" strokeDasharray="60" />
              <g className="br-cross"><path d="M40 40 L80 80" stroke="#e3262b" strokeWidth="3" strokeDasharray="80" /><path d="M80 40 L40 80" stroke="#e3262b" strokeWidth="3" strokeDasharray="80" /></g>
            </svg>
            <span className="coord absolute left-3 top-3">VERIFIED?</span>
          </div>
          <div className="br-cell col-span-12 md:col-span-4 row-span-2 md:row-span-3 relative overflow-hidden border-t border-line md:border-r">
            <Slices src={asset('img/die.jpg')} n={12} seed={9} spread={300} className="br-die absolute inset-0 photo" style={{ ['--g' as string]: 0 }} />
            <Thermal className="absolute right-[8%] top-[12%] w-[18%] aspect-square" hot={[0.9, 0.1]} heat={0.7} seed={21} />
            <span className="coord absolute left-3 bottom-3 bg-paper px-1">DIE · DESIGN SECRET</span>
          </div>
          <div className="br-cell col-span-12 md:col-span-4 row-span-2 md:row-span-3 border-t border-line flex flex-col justify-end p-[2vw]">
            <Scramble as="p" className="label text-mute mb-4 block" text="003 — 2015" />
            <p className="body-m">
              In 2015, reports said SIM keys were stolen from the largest maker of all. Nobody outside could check what was taken, or how.
            </p>
          </div>
        </div>

        {/* ---------------- the band and the breaking word ---------------- */}
        <div className="br-band absolute inset-x-0 top-0 h-[52svh] bg-ink origin-top grit" style={{ transform: 'scaleY(0)' }} />
        <div className="br-word absolute inset-x-0 top-[30svh] h-[38svh] opacity-0 mix-blend-difference">
          <Shatter text="ONE BREACH" ctl={shatter} className="w-full h-full" color="#f2f1ee" />
        </div>
        <span className="br-meta coord absolute left-[var(--pad)] top-[14svh] text-bone">INCIDENT · 2015</span>
        <span className="br-meta coord absolute right-[var(--pad)] top-[14svh] text-bone">SCOPE · UNKNOWN</span>
        <div className="br-after absolute left-[var(--pad)] right-[var(--pad)] bottom-[10svh] flex flex-wrap items-end justify-between gap-6">
          <p className="loud loud-l loud-narrow">
            <span className="mask-line"><span className="mask-inner">One breach.</span></span>
            <span className="mask-line"><span className="mask-inner text-thermal">Millions of keys.</span></span>
          </p>
          <p className="mask-line body-m max-w-[36ch]"><span className="mask-inner">Every SIM from that factory trusted the same sealed process. When it leaked, nobody could tell which ones.</span></p>
        </div>
      </div>
    </section>
  )
}

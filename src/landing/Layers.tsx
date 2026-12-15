import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { LAYERS } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Thermal } from '../components/Thermal'
import { asset } from '../lib/paths'

/** Texture tiles that sit between the numerals, like the reference's photo-and-type grid. */
const TEX: { style: CSSProperties; node?: ReactNode }[] = [
  { style: { backgroundImage: `url(${asset('img/die.jpg')})`, backgroundSize: '320%', backgroundPosition: '20% 30%' } },
  { style: { background: 'radial-gradient(circle, #0e0e0e 34%, transparent 36%) 0 0 / 11px 11px, #dddcd9' } },
  { style: { backgroundImage: `url(${asset('img/waves.jpg')})`, backgroundSize: '260%', backgroundPosition: '60% 40%' } },
  { style: { background: 'repeating-linear-gradient(-45deg, #0e0e0e 0 9px, transparent 9px 18px)' } },
  { style: { background: '#0e0e0e' }, node: <Thermal className="absolute inset-[18%]" hot={[0.2, 0.2]} heat={0.8} seed={31} /> },
  { style: { backgroundImage: `url(${asset('img/sim.jpg')})`, backgroundSize: '210%', backgroundPosition: '15% 45%' } },
]
const WORDS = ['TRUST', 'CODE', 'KEYS', 'SILICON', 'ALL OF IT']

/**
 * Chapter 4. Twelve tiles flip in: the six open layers as big serif numerals, between textured
 * tiles. A label band across the middle swaps its word as you scroll; the first is struck out.
 * Hovering a layer tile tells you what is inside it.
 */
export function Layers() {
  const root = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB } })
      tl.from('.ly-head .mask-inner', { yPercent: 110, duration: 0.08, stagger: 0.03, ease: 'power3.out' }, 0)
        .from('.ly-tile', { rotationX: -95, opacity: 0, transformOrigin: '50% 0%', duration: 0.12, stagger: { each: 0.018, from: 'random' }, ease: 'power3.out' }, 0.04)
        .from('.ly-num', { yPercent: 60, duration: 0.14, stagger: 0.02, ease: 'power3.out' }, 0.08)
        .fromTo('.ly-band', { scaleX: 0 }, { scaleX: 1, duration: 0.06, ease: 'expo.out' }, 0.3)
        .from('.ly-strike', { scaleX: 0, duration: 0.04 }, 0.36)
      WORDS.forEach((_, i) => {
        if (i === 0) return
        const at = 0.42 + (i - 1) * 0.12
        tl.to(`.ly-w${i - 1}`, { yPercent: -100, opacity: 0, duration: 0.03 }, at)
          .fromTo(`.ly-w${i}`, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.03 }, at)
          // the tiles jolt sideways on every change, like a bad cut
          .to('.ly-grid', { x: () => (Math.random() - 0.5) * 40, duration: 0.008, yoyo: true, repeat: 3 }, at)
      })
      tl.to('.ly-grid', { scale: 0.92, duration: 0.2 }, 0.8).to({}, { duration: 0.01 }, 0.99)
    }, root)
    return () => ctx.revert()
  }, [])

  const tiles: ReactNode[] = []
  LAYERS.slice().reverse().forEach((l, i) => {
    tiles.push(
      <div key={`l${i}`} className="ly-tile group relative overflow-hidden border-r border-b border-ink/80 bg-paper aspect-[1/1.15]" tabIndex={0}>
        <span className={`ly-num absolute inset-0 grid place-items-center serif leading-none text-[clamp(64px,10vw,180px)] ${i % 2 ? 'text-bone bg-ink' : ''}`}
          style={{ clipPath: i % 3 === 0 ? 'polygon(0 0,100% 0,100% 62%,0 100%)' : undefined }}>
          {i + 1}
        </span>
        <span className={`absolute left-2 top-2 label-s ${i % 2 ? 'text-bone' : ''}`}>{l.n}</span>
        <div className="absolute inset-0 overflow-hidden bg-ink text-bone p-3 flex flex-col justify-end translate-y-full group-hover:translate-y-0 group-focus:translate-y-0 transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)]">
          <span className="label text-acid">{l.name}</span>
          <span className="mono text-[10.5px] leading-[1.45] mt-2 text-bone/80 max-md:hidden">{l.note}</span>
        </div>
      </div>,
    )
    const t = TEX[i]
    tiles.push(
      <div key={`t${i}`} className="ly-tile relative overflow-hidden border-r border-b border-ink/80 aspect-[1/1.15]" style={t.style}>{t.node}</div>,
    )
  })

  return (
    <section ref={root} id="layers" className="relative" style={{ height: reducedMotion ? 'auto' : '340svh' }}>
      <div className="sticky top-0 min-h-[100svh] md:h-[100svh] overflow-hidden flex flex-col justify-center px-[var(--pad)] py-[12svh] gap-[4svh]">
        <div className="ly-head flex flex-wrap items-end justify-between gap-6">
          <h2 className="loud loud-l loud-narrow">
            <span className="mask-line"><span className="mask-inner">Open all</span></span>
            <span className="mask-line"><span className="mask-inner">the way <span className="serif normal-case font-normal tracking-normal">down.</span></span></span>
          </h2>
          <p className="body-m max-w-[40ch]">The code, the way it handles keys, and the chip's own design are all public. Six layers, every one of them checkable. Hover one.</p>
        </div>

        <div className="relative [perspective:1200px]">
          <div className="ly-grid grid grid-cols-4 md:grid-cols-6 border-l border-t border-ink/80">
            {tiles}
          </div>
          <div className="ly-band absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-bone border border-ink px-[3vw] py-[1.4vw] pointer-events-none overflow-hidden" style={{ transformOrigin: 'center' }}>
            <div className="relative h-[1em] loud loud-l italic loud-narrow md:[font-stretch:125%] text-center leading-none">
              {/* the band is as wide as its longest word, plus room for the slant; the words sit over it */}
              <span className="invisible block whitespace-nowrap px-[0.14em]" aria-hidden="true">
                {WORDS.reduce((a, w) => (w.length > a.length ? w : a), '')}
              </span>
              {WORDS.map((w, i) => (
                <span key={w} className={`ly-w${i} absolute inset-0 grid place-items-center whitespace-nowrap ${i ? 'opacity-0' : ''}`}>
                  {w}
                  {i === 0 && <span className="ly-strike absolute left-[-4%] right-[-4%] top-1/2 h-[0.08em] bg-signal origin-left" />}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

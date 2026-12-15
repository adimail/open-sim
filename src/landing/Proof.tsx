import { useLayoutEffect, useRef } from 'react'
import { BUBBLES, PROOF_CHECKS } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Thermal } from '../components/Thermal'
import { Scramble } from '../components/Type'
import { asset } from '../lib/paths'

/** Where each bubble settles (percent of the cluster box) and how big it is. */
const SPOTS = [
  { x: 8, y: 30, s: 30 }, { x: 40, y: 6, s: 22 }, { x: 64, y: 30, s: 28 }, { x: 36, y: 50, s: 24 },
  { x: 72, y: 66, s: 20 }, { x: 10, y: 70, s: 18 }, { x: 46, y: 80, s: 16 },
]

function skin(s: string) {
  if (s === 'ink') return 'bg-ink text-bone'
  if (s === 'line') return 'border-2 border-ink text-ink'
  if (s === 'half') return 'text-ink bg-paper'
  if (s === 'photo') return 'text-bone'
  return 'text-ink'
}

/**
 * Chapter 6, after the reference's "TAXES" and its cluster of numbered balls: one heavy word, then
 * the numbers roll in from the right, each a different texture, and keep floating.
 */
export function Proof() {
  const root = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB } })
      // phones start tighter: at 0.4em the word runs off both edges of a narrow screen
      tl.fromTo('.pf-word', { xPercent: 0, letterSpacing: innerWidth < 1024 ? '0.12em' : '0.4em' }, { letterSpacing: '-0.02em', duration: 0.18, ease: 'power3.out' }, 0)
        .to('.pf-word-wrap', { x: () => (innerWidth < 1024 ? 0 : -innerWidth * 0.23), duration: 0.3, ease: 'power2.inOut' }, 0.2)
        .from('.pf-bubble', {
          x: () => innerWidth * (0.5 + Math.random() * 0.4), y: () => (Math.random() - 0.5) * innerHeight * 0.8,
          rotation: () => 180 + Math.random() * 360, scale: 0.2, duration: 0.3, stagger: 0.04, ease: 'back.out(1.4)',
        }, 0.22)
        .from('.pf-check', { opacity: 0, x: -20, duration: 0.06, stagger: 0.03 }, 0.62)
        .from('.pf-tick', { scale: 0, duration: 0.04, stagger: 0.03, ease: 'back.out(3)' }, 0.64)
        .from('.pf-vector', { opacity: 0, duration: 0.06 }, 0.8)
        .to({}, { duration: 0.02 }, 0.98)
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="proof" className="relative" style={{ height: reducedMotion ? 'auto' : '320svh' }}>
      <div className="sticky top-0 min-h-[100svh] md:h-[100svh] overflow-hidden">
        <div className="absolute left-[var(--pad)] top-[12svh] flex flex-col gap-3 z-10">
          <Scramble as="span" className="label text-mute" text="006 — PROOF" />
          <p className="aside-m">It works, today.</p>
        </div>

        <div className="pf-word-wrap absolute inset-0 flex items-start lg:items-center justify-center pt-[24svh] lg:pt-0 pointer-events-none">
          <span className="pf-word loud loud-xl whitespace-nowrap">VERIFIED</span>
        </div>

        {/* the cluster */}
        <div className="absolute right-[2vw] top-[12svh] w-[min(52vw,760px)] aspect-square max-lg:hidden">
          {BUBBLES.map((b, i) => {
            const p = SPOTS[i]
            return (
              <div key={b.k} className="pf-bubble absolute" style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.s}%` }}>
                <div className={`pf-float relative aspect-square rounded-full overflow-hidden grid place-items-center ${skin(b.skin)}`} style={{ animationDelay: `${-i * 1.3}s` }}>
                  {b.skin === 'half' && <span className="absolute inset-0" style={{ background: 'radial-gradient(circle, rgba(14,14,14,0.85) 30%, transparent 33%) 0 0 / 9px 9px' }} />}
                  {b.skin === 'photo' && <span className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${asset('img/die.jpg')})`, filter: 'contrast(1.4) brightness(0.55)' }} />}
                  {b.skin === 'thermal' && <Thermal className="absolute inset-0" hot={[0.8, 0.2]} heat={0.8} seed={61 + i} />}
                  <span className="relative flex flex-col items-center">
                    <span className={`grot font-[700] leading-none tracking-[-0.04em] text-[clamp(28px,4.4vw,80px)] ${b.skin === 'half' ? 'bg-paper px-2' : ''}`}>{b.v}</span>
                  </span>
                </div>
                <span className="coord block text-center mt-2">{b.k}</span>
              </div>
            )
          })}
        </div>

        <div className="absolute left-[var(--pad)] right-[var(--pad)] lg:right-auto bottom-[8svh] max-w-[46ch] z-10">
          <ul className="grid gap-2 mb-6">
            {PROOF_CHECKS.map(c => (
              <li key={c.t} className="pf-check flex items-center gap-3 mono text-[12.5px]">
                <span className="pf-tick grid place-items-center w-4 h-4 bg-ink text-acid text-[10px]">✓</span>{c.t}
              </li>
            ))}
          </ul>
          <p className="pf-vector label leading-[1.7] bg-ink text-bone inline-block px-2 py-1">3GPP TS 35.208 · TEST SET 1 · RES a54211d5e3ba50bf · MATCHED</p>
          {/* on phones and portrait tablets the numbers sit here instead of floating */}
          <div className="lg:hidden grid grid-cols-3 gap-4 mt-8">
            {BUBBLES.slice(0, 6).map(b => (
              <div key={b.k}><div className="grot font-[700] text-[34px] leading-none">{b.v}</div><div className="coord mt-1 whitespace-normal">{b.k}</div></div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

import { useLayoutEffect, useRef } from 'react'
import { STRAIGHT } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Scramble } from '../components/Type'

/**
 * Chapter 9. Straight talk after the proof: what is the 3GPP standard, what is actually new,
 * and what is not solved yet. Four columns, each stamped in as it crosses the screen.
 */
export function Straight() {
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.st-col').forEach(col => {
        gsap.timeline({ scrollTrigger: { trigger: col, start: 'top 95%', end: 'top 45%', scrub: SCRUB } })
          .fromTo(col.querySelector('.st-rule'), { scaleX: 0 }, { scaleX: 1, ease: 'none' }, 0)
          .fromTo(col.querySelector('.st-k'), { letterSpacing: '0.4em', opacity: 0.15 }, { letterSpacing: '-0.01em', opacity: 1, ease: 'power2.out' }, 0)
          .from(col.querySelectorAll('.st-fade'), { opacity: 0, y: 20, stagger: 0.08, ease: 'power2.out' }, 0.25)
      })
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="straight" className="relative px-[var(--pad)] py-[18svh]">
      <div className="flex flex-wrap justify-between items-end gap-6 mb-[4svh]">
        <h2 className="loud loud-l loud-narrow">Straight <span className="serif normal-case font-normal tracking-normal">talk.</span></h2>
        <Scramble as="span" className="label text-mute" text="009 — WHAT'S STANDARD, WHAT'S NEW" />
      </div>
      <p className="mono text-[12.5px] leading-[1.65] text-ink-2 max-w-[70ch] mb-[8svh]">
        Refusing fake networks and replays is what every SIM does. We show we follow the standard.
        The new part is where the key lives. And here is what we haven't solved yet.
      </p>
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-x-10 gap-y-[8svh]">
        {STRAIGHT.map((c, i) => (
          <div key={c.k} className="st-col relative pt-6">
            <span className="st-rule absolute left-0 right-0 top-0 h-px bg-ink origin-left" />
            <div className="flex items-baseline justify-between gap-4">
              <span className="st-k stencil font-[800] uppercase leading-[0.85] text-[clamp(44px,5vw,88px)] whitespace-nowrap" style={{ filter: 'url(#stamp)' }}>
                {c.k}
              </span>
              <span className={`st-fade label px-2 py-1 whitespace-nowrap ${i === 2 ? 'bg-acid' : 'border border-ink'}`}>{c.title}</span>
            </div>
            <ul className="grid gap-5 mt-6">
              {c.items.map(it => (
                <li key={it.t} className="st-fade">
                  <p className="aside-m">{it.t}</p>
                  <p className="mono text-[12.5px] leading-[1.65] text-ink-2 mt-1 max-w-[46ch]">{it.d}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

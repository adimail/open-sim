import { useLayoutEffect, useRef } from 'react'
import { ROADMAP } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Scramble } from '../components/Type'

/**
 * Chapter 10. Each phase is stamped in: a rough stencil word that arrives spread wide, like the
 * reference's "T A X E S", and pulls together as it crosses the screen.
 */
export function Roadmap() {
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.rm-row').forEach(row => {
        gsap.timeline({ scrollTrigger: { trigger: row, start: 'top 95%', end: 'top 35%', scrub: SCRUB } })
          // transform and opacity only: letter-spacing would re-run the stamp filter on every frame
          .fromTo(row.querySelector('.rm-phase'), { scaleX: 1.45, opacity: 0.15, x: 60 }, { scaleX: 1, opacity: 1, x: 0, ease: 'power2.out' }, 0)
          .from(row.querySelectorAll('.rm-fade'), { opacity: 0, y: 24, stagger: 0.1, ease: 'power2.out' }, 0.3)
          .fromTo(row.querySelector('.rm-rule'), { scaleX: 0 }, { scaleX: 1, ease: 'none' }, 0)
      })
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <section ref={root} id="roadmap" className="relative px-[var(--pad)] py-[18svh]">
      <div className="flex flex-wrap justify-between items-end gap-6 mb-[8svh]">
        <h2 className="loud loud-l loud-narrow">What comes <span className="serif normal-case font-normal tracking-normal">next.</span></h2>
        <Scramble as="span" className="label text-mute" text="010 — ROADMAP" />
      </div>
      <ol>
        {ROADMAP.map((r, i) => (
          <li key={r.phase} className="rm-row relative grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] gap-4 md:gap-10 items-end py-[4svh]">
            <span className="rm-rule absolute left-0 right-0 top-0 h-px bg-ink origin-left" />
            <span className="rm-phase inline-block origin-left will-change-transform stencil font-[800] uppercase leading-[0.82] text-[clamp(64px,11vw,200px)] whitespace-nowrap" style={{ filter: 'url(#stamp)' }}>
              {r.phase}
            </span>
            <div className="rm-fade">
              <p className="aside-m">{r.t}</p>
              <p className="mono text-[12.5px] leading-[1.65] text-ink-2 mt-2 max-w-[46ch]">{r.d}</p>
            </div>
            <span className={`rm-fade label px-2 py-1 self-start md:self-end whitespace-nowrap ${i === 0 ? 'bg-acid' : 'border border-ink'}`}>{r.status}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

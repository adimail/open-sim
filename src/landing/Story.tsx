import { useLayoutEffect, useRef } from 'react'
import { STORY } from '../lib/content'
import { gsap, reducedMotion, ScrollTrigger, scrollTo } from '../lib/scroll'
import { Link, ROUTES } from '../lib/router'
import { SimMorph } from '../three/SimMorph'
import { RollText } from '../components/RollText'

/** Which side the shape sits on per stage (+1 right, -1 left); the copy takes the other. */
const SIDE = [1, -1, 1, -1, 1]
const ease = (t: number) => t * t * (3 - 2 * t)
const DOTS = ['', 'dot-orange', 'dot-olive']

function placement(sd: number) {
  const base = 'absolute flex flex-col gap-5 left-0 right-0 bottom-[9vh] px-[var(--pad)]'
  const desk = 'md:px-0 md:bottom-auto md:top-1/2 md:-translate-y-1/2'
  return sd > 0
    ? `${base} ${desk} md:left-[var(--pad)] md:right-auto md:max-w-[min(700px,50vw)]`
    : `${base} ${desk} md:right-[calc(var(--pad)+28px)] md:left-auto md:max-w-[min(540px,38vw)]`
}

/**
 * Section 001. One sticky screen holds the particle SIM; scrolling through five screens morphs it
 * shape to shape while each panel of copy fades in on the opposite side.
 */
export function Story() {
  const root = useRef<HTMLElement>(null)
  const stage = useRef(0)
  const side = useRef(SIDE[0])
  const panels = useRef<(HTMLDivElement | null)[]>([])
  const ticks = useRef<(HTMLSpanElement | null)[]>([])

  useLayoutEffect(() => {
    const n = STORY.length
    const apply = (p: number) => {
      const seg = p * (n - 1)
      const i = Math.min(n - 2, Math.floor(seg))
      // hold the shape for the first part of each screen, then morph
      const m = ease(Math.min(1, Math.max(0, (seg - i - 0.35) / 0.65)))
      const s = i + m
      stage.current = s
      side.current = SIDE[i] + (SIDE[i + 1] - SIDE[i]) * m
      const active = Math.round(s)
      panels.current.forEach((el, k) => {
        if (!el) return
        const d = s - k
        const o = 1 - Math.min(1, Math.abs(d) * 2.4)
        el.style.opacity = String(o)
        el.style.transform = `translate3d(0, ${-d * 70}px, 0)`
        el.style.pointerEvents = o > 0.6 ? 'auto' : 'none'
        el.style.visibility = o <= 0.001 ? 'hidden' : 'visible'
      })
      ticks.current.forEach((t, k) => t?.classList.toggle('on', k === active))
    }
    const st = ScrollTrigger.create({
      trigger: root.current, start: 'top top', end: 'bottom bottom', onUpdate: s => apply(s.progress),
    })
    apply(0)

    // hero intro: lines slide up out of their masks
    const ctx = gsap.context(() => {
      if (reducedMotion) return
      gsap.from('.hero-in', { yPercent: 115, duration: 1.3, ease: 'expo.out', stagger: 0.08, delay: 0.35 })
      gsap.from('.hero-fade', { opacity: 0, y: 16, duration: 1.2, ease: 'expo.out', stagger: 0.08, delay: 0.8 })
    }, root)
    return () => { st.kill(); ctx.revert() }
  }, [])

  return (
    <section ref={root} id="top" data-index="001" className="relative" style={{ height: `${STORY.length * 100}vh` }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <div className="absolute inset-0 story-glow" aria-hidden="true" />
        <div className="absolute inset-0"><SimMorph stage={stage} side={side} /></div>

        {STORY.map((s, k) => {
          const hero = k === 0
          return (
            <div key={k} ref={el => { panels.current[k] = el }} className={placement(SIDE[k])} style={{ opacity: hero ? 1 : 0 }}>
              <div className="flex items-center gap-3">
                {hero
                  ? <span className="eyebrow hero-fade flex items-center gap-2"><span className="dot" />The SIM, opened</span>
                  : <><span className="chip gap-2 bg-white/70"><span className={`dot ${DOTS[k % 3]}`} />{s.tag}</span><span className="eyebrow-mute mono">{String(k).padStart(2, '0')} / {String(STORY.length - 1).padStart(2, '0')}</span></>}
              </div>
              {hero ? (
                <h1 className="h-hero">
                  {['Every connected device', 'trusts a chip nobody', 'can inspect.'].map((l, i) => (
                    <span className="split-line" key={i}><span className={`split-inner hero-in ${i === 2 ? 'text-tri' : ''}`}>{l}</span></span>
                  ))}
                </h1>
              ) : (
                <h2 className="h-l">{s.title}</h2>
              )}
              <p className={`lede ${hero ? 'hero-fade' : ''}`}>{s.body}</p>
              {hero && (
                <div className="flex flex-wrap gap-3 hero-fade">
                  <Link to={ROUTES.paper} className="btn btn-dark group"><RollText text="See how it works" /><span aria-hidden>→</span></Link>
                  <button className="btn btn-line group bg-white/60" onClick={() => scrollTo('#industries')}><RollText text="Who it's for" /></button>
                </div>
              )}
            </div>
          )
        })}

        {/* progress rail */}
        <div className="absolute right-4 top-1/2 -translate-y-1/2 hidden xl:flex flex-col items-end gap-3" aria-hidden="true">
          {STORY.map((_, k) => <span key={k} ref={el => { ticks.current[k] = el }} className="story-tick" />)}
        </div>
      </div>
    </section>
  )
}

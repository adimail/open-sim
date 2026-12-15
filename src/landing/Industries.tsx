import { useLayoutEffect, useRef } from 'react'
import { ALSO_FOR, INDUSTRIES } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Reveal } from '../components/Reveal'
import { Scene } from './Scenes'

/** Each industry wears one of the three accents. */
const ACCENT = [
  { dot: '', text: 'text-violet' },
  { dot: 'dot-orange', text: 'text-orange' },
  { dot: 'dot-olive', text: 'text-olive' },
  { dot: 'dot-orange', text: 'text-orange' },
]

export function Industries() {
  const pin = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      if (reducedMotion) return
      // desktop: the four industries pass by sideways while the section is pinned
      const mm = gsap.matchMedia()
      mm.add('(min-width: 900px)', () => {
        const t = track.current!
        const dist = () => t.scrollWidth - window.innerWidth
        gsap.to(t, {
          x: () => -dist(), ease: 'none',
          scrollTrigger: { trigger: pin.current, start: 'top top', end: () => `+=${dist()}`, pin: true, scrub: SCRUB, invalidateOnRefresh: true, anticipatePin: 1 },
        })
      })
    })
    return () => ctx.revert()
  }, [])

  return (
    <section id="industries" className="relative">
      <div className="wrap px-[var(--pad)] pt-[16vh] pb-[8vh] grid lg:grid-cols-2 gap-10 items-end">
        <Reveal lines={['Built for the machines', <span className="text-tri" key="b">that matter.</span>]} className="h-xl" />
        <p className="lede lg:justify-self-end">
          Four industries already run on SIMs inside machines. Each trusts a chip it can't inspect. Here is what changes when it can.
        </p>
      </div>

      <div ref={pin} className="relative md:h-[100svh] md:overflow-hidden">
        <div ref={track} className="flex flex-col md:flex-row md:h-full md:items-center md:pt-[90px] gap-6 md:gap-8 px-[var(--pad)] md:w-max">
          {INDUSTRIES.map((ind, n) => (
            <article key={ind.id} className="ind-panel md:w-[min(1320px,88vw)] md:h-[min(calc(100svh-150px),760px)] rounded-[28px] bg-paper p-6 md:p-10 grid md:grid-cols-[1fr_1.05fr] gap-8 md:gap-10 shrink-0">
              <div className="flex flex-col min-h-0">
                <div className="flex items-center gap-3">
                  <span className="chip gap-2 bg-white"><span className={`dot ${ACCENT[n].dot}`} />{ind.name}</span>
                  <span className="mono text-[11px] text-mute">{ind.n} / 04</span>
                </div>
                <h3 className="h-l mt-6 max-w-[14ch]">{ind.headline}</h3>
                <dl className="mt-8 grid gap-4 text-[14px]">
                  <Row k="Today" v={ind.today} />
                  <Row k="The gap" v={ind.pain} />
                  <Row k="With Open SIM" v={ind.gives} accent={ACCENT[n].text} />
                </dl>
                <div className="mt-auto pt-8 grid grid-cols-2 gap-3">
                  {ind.uses.map(u => (
                    <div key={u.t} className="use-card rounded-[16px] bg-white p-4 border border-line">
                      <div className="text-[13px] font-medium flex items-center gap-2"><span className={`dot ${ACCENT[n].dot}`} />{u.t}</div>
                      <p className="text-[12px] leading-[1.5] text-mute mt-1.5">{u.d}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="relative rounded-[22px] iris overflow-hidden min-h-[300px]">
                <div className="absolute inset-0 p-4 md:p-6"><Scene id={ind.id} /></div>
                <span className="absolute left-5 top-5 chip bg-white/70 border-white/70">Use case</span>
              </div>
            </article>
          ))}
          <aside className="md:w-[min(460px,40vw)] md:h-[min(calc(100svh-150px),760px)] rounded-[28px] bg-ink text-white p-8 md:p-10 flex flex-col shrink-0">
            <span className="eyebrow-mute text-white/50">Also for</span>
            <div className="mt-auto grid gap-8">
              {ALSO_FOR.map(a => (
                <div key={a.t}>
                  <div className="h-m">{a.t}</div>
                  <p className="text-white/60 mt-2 text-[14px]">{a.d}</p>
                </div>
              ))}
              <p className="text-[12px] text-white/40 border-t border-white/10 pt-5">
                Not yet for consumer phones or public mobile operators: they need certification that is months away.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}

function Row({ k, v, accent }: { k: string; v: string; accent?: string }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-4 border-t border-line pt-4">
      <dt className={`text-[12px] font-medium ${accent ?? 'text-mute'}`}>{k}</dt>
      <dd className={accent ? 'text-ink' : 'text-ink/80'}>{v}</dd>
    </div>
  )
}

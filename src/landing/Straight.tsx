import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FORGE_BEATS, SILICON_STEPS, SILICON_USES, STRAIGHT } from '../lib/content'
import { gsap, reducedMotion, ScrollTrigger, SCRUB } from '../lib/scroll'
import { Scramble } from '../components/Type'

/** Where in the chapter (0..1) the dark scene has taken the screen and its story starts. */
const SCENE_AT = 0.22
/** Mirrors chipStory.ts (kept here so the words don't wait for the 3D code to download). */
const NEW_BEATS = [0, 0.13, 0.23, 0.33]
const NEW_END = 0.42
const OPEN_AT = 0.46
const openOf = (s: number) => Math.max(0, (s - OPEN_AT) / (1 - OPEN_AT))

type View = { phase: 'new' | 'open'; beat: number; step: number }
const STILL_VIEW: View = { phase: 'open', beat: 3, step: SILICON_STEPS.length - 1 }

/**
 * Chapter 7. Straight talk, in order: what it is today, then what every SIM does (the standard),
 * then the new part. NEW is stamped over it; a dark disc opens out of it onto the Dabao board in 3D,
 * which shows the four new things round its own chip (the key born inside, the vault, the wrap,
 * AES), then comes apart down to the die: "Open it up". One scene, one canvas, start to end.
 *
 * Smoothness: every scrubbed tween here moves only transform and opacity; the 3D scene is its own
 * download, built and its shaders compiled before it is first shown, and it draws only when
 * something on it changes.
 */
export function Straight() {
  const root = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const hud = useRef<HTMLSpanElement>(null)
  const sceneP = useRef(reducedMotion ? 0.93 : -1)
  const [view, setView] = useState<View>(reducedMotion ? STILL_VIEW : { phase: 'new', beat: 0, step: 0 })
  const [today, standard, fresh] = STRAIGHT

  useLayoutEffect(() => {
    if (reducedMotion) return
    let last = ''
    const st = ScrollTrigger.create({
      trigger: root.current, start: 'top top', end: 'bottom bottom',
      onUpdate: s => {
        const q = Math.max(0, (s.progress - SCENE_AT) / (1 - SCENE_AT))
        // -1 tells the scene it is still hidden behind the paper: it draws nothing until the disc opens
        sceneP.current = s.progress < 0.17 ? -1 : q
        let beat = 0
        NEW_BEATS.forEach((b, i) => { if (q >= b) beat = i })
        let step = 0
        const P = openOf(q)
        SILICON_STEPS.forEach((x, i) => { if (P >= x.at) step = i })
        const phase = q < (NEW_END + OPEN_AT) / 2 ? 'new' : 'open'
        const key = `${phase}${beat}${step}`
        // React only hears about it when the words actually change
        if (key !== last) { last = key; setView({ phase, beat, step }) }
      },
    })
    const narrow = innerWidth < 900
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom bottom', scrub: SCRUB } })
      // 1. today
      tl.from('.st-today', { y: 60, opacity: 0, duration: 0.035, ease: 'power3.out' }, 0.005)
        .fromTo('.st-today .st-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.03 }, 0.005)
        .from('.st-today .st-k', { scale: 1.5, opacity: 0, duration: 0.03, ease: 'power3.out' }, 0.012)
      // 2. the standard (on a phone it takes today's place)
      if (narrow) tl.to('.st-today', { opacity: 0, y: -40, duration: 0.02 }, 0.06)
      tl.from('.st-standard', { y: 60, opacity: 0, duration: 0.035, ease: 'power3.out' }, 0.06)
        .fromTo('.st-standard .st-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.03 }, 0.06)
        .from('.st-standard .st-k', { scale: 1.5, opacity: 0, duration: 0.03, ease: 'power3.out' }, 0.067)
      // 3. NEW is stamped over it; a dark disc grows out of it and covers the screen; the scene fades up
      tl.to('.st-paper', { opacity: 0.1, scale: 0.97, duration: 0.03 }, 0.13)
        .fromTo('.st-new', { scale: 2.2, opacity: 0, rotate: -8 }, { scale: 1, opacity: 1, rotate: -3, duration: 0.025, ease: 'expo.out' }, 0.13)
        .fromTo('.st-disc', { scale: 0 }, { scale: 1, duration: 0.05, ease: 'power2.in' }, 0.16)
        .to('.st-new', { scale: 1.6, opacity: 0, duration: 0.035, ease: 'power2.in' }, 0.175)
        .fromTo('.st-scene', { opacity: 0 }, { opacity: 1, duration: 0.025 }, 0.2)
        .to({}, { duration: 0.001 }, 0.999)
    }, root)
    return () => { st.kill(); ctx.revert() }
  }, [])

  // the 3D scene: fetched and built early, in idle steps, so it is ready, compiled and uploaded long
  // before the disc opens
  useEffect(() => {
    const el = host.current!
    let stop: (() => void) | null = null
    let dead = false, started = false
    const start = () => {
      if (started || dead) return
      started = true
      io.disconnect(); clearTimeout(t)
      Promise.all([import('../three/chipStory'), document.fonts.ready]).then(([m]) => {
        if (dead) return
        stop = m.mountChipStory(el, sceneP, { labels: labels.current!, tip: tip.current!, hud: hud.current! }, reducedMotion).dispose
      })
    }
    // build while the visitor is still reading the opening (the hero is light work), or as soon as
    // the chapter comes within a few screens, whichever is first
    const t = window.setTimeout(start, 2500)
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) start() }, { rootMargin: '350% 0px' })
    io.observe(el)
    return () => { dead = true; io.disconnect(); clearTimeout(t); stop?.() }
  }, [])

  const col = (c: typeof today, cls: string) => (
    <div className={`${cls} relative pt-6`}>
      <span className="st-rule absolute left-0 right-0 top-0 h-px bg-ink origin-left" />
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <span className="st-k stencil font-[800] uppercase leading-[0.85] text-[clamp(56px,7vw,128px)] whitespace-nowrap origin-left will-change-transform" style={{ filter: 'url(#stamp)' }}>{c.k}</span>
        <span className="label px-2 py-1 whitespace-nowrap border border-ink">{c.title}</span>
      </div>
      <ul className="grid gap-5 mt-6">
        {c.items.map(it => (
          <li key={it.t}>
            <p className="aside-m">{it.t}</p>
            <p className="mono text-[12.5px] leading-[1.65] text-ink-2 mt-1 max-w-[52ch]">{it.d}</p>
          </li>
        ))}
      </ul>
    </div>
  )

  const open = view.phase === 'open'
  const step = SILICON_STEPS[view.step]
  const lastStep = open && view.step === SILICON_STEPS.length - 1

  return (
    <section ref={root} id="straight" className="relative" style={{ height: reducedMotion ? 'auto' : '950svh' }}>
      <div className={reducedMotion ? '' : 'sticky top-0 h-[100svh] overflow-hidden'}>
        {/* paper: today, then the standard */}
        <div className={`st-paper ${reducedMotion ? 'relative' : 'absolute inset-0'} px-[var(--pad)] pt-[96px] pb-[6svh] flex flex-col`}>
          <div className="flex flex-wrap justify-between items-end gap-6 mb-[4svh]">
            <h2 className="loud loud-l loud-narrow">Straight <span className="serif normal-case font-normal tracking-normal">talk.</span></h2>
            <Scramble as="span" className="label text-mute" text="007 — TODAY, THE STANDARD, WHAT'S NEW" />
          </div>
          <p className="mono text-[12.5px] leading-[1.65] text-ink-2 max-w-[70ch] mb-[6svh] max-md:hidden">
            Refusing fake networks and replays is what every SIM does. We show we follow the standard.
            The new part is where the key lives.
          </p>
          <div className="grid md:grid-cols-2 gap-x-14 gap-y-10 max-[899px]:[&>*]:[grid-area:1/1]">
            {col(today, 'st-today')}
            {col(standard, 'st-standard')}
          </div>
        </div>

        {!reducedMotion && (
          <>
            {/* the disc that opens onto the scene: a scaled circle, so only the compositor works */}
            <div className="absolute inset-0 grid place-items-center pointer-events-none z-10 overflow-hidden">
              <span className="st-disc block shrink-0 rounded-full bg-[#0b0b0c] will-change-transform" style={{ width: '160vmax', height: '160vmax', transform: 'scale(0)' }} />
            </div>
            {/* the stamp */}
            <div className="absolute inset-0 grid place-items-center pointer-events-none z-30">
              <span className="st-new stencil font-[900] uppercase leading-[0.8] text-[clamp(120px,30vw,520px)] text-acid opacity-0 will-change-transform" style={{ filter: 'url(#stamp)' }}>New</span>
            </div>
          </>
        )}

        {/* the scene */}
        <div className={`st-scene ${reducedMotion ? 'relative h-[100svh]' : 'absolute inset-0 opacity-0'} z-20 bg-[#0b0b0c] text-bone`}>
          <div ref={host} className="absolute inset-0" aria-hidden="true" />
          <div ref={labels} className="absolute inset-0 pointer-events-none" aria-hidden="true" />
          <div ref={tip} className="si-tip" aria-hidden="true" />
          <div className="absolute inset-y-0 left-0 w-[46%] max-md:hidden pointer-events-none bg-gradient-to-r from-[#0b0b0c] via-[#0b0b0c]/70 to-transparent" />

          <div className="relative z-10 h-full flex flex-col justify-between px-[var(--pad)] pt-[88px] pb-[5svh] pointer-events-none">
            {/* the title: NEW, then OPEN IT UP */}
            <div className="relative h-[clamp(92px,11vw,180px)]">
              <div className={`absolute inset-0 flex flex-col gap-3 transition-[opacity,transform] duration-700 ${open ? 'opacity-0 -translate-y-4' : 'opacity-100'}`}>
                <span className="label text-bone/55">007 — {fresh.title}</span>
                <h3 className="stencil font-[900] uppercase leading-[0.82] text-[clamp(64px,9vw,160px)] text-acid" style={{ filter: 'url(#stamp)' }}>New</h3>
              </div>
              <div className={`absolute inset-0 flex flex-col gap-3 transition-[opacity,transform] duration-700 ${open && !lastStep ? 'opacity-100' : 'opacity-0 translate-y-4'}`}>
                <span className="label text-bone/55">007 — The silicon</span>
                <h3 className="loud loud-l loud-narrow">Open it <span className="serif normal-case font-normal tracking-normal">up.</span></h3>
              </div>
            </div>

            {/* the words */}
            <div className="relative max-w-[440px] max-md:mt-auto max-md:mb-3">
              {!open ? (
                <ol className="grid gap-4 max-md:bg-[#0b0b0c]/85 max-md:p-4">
                  {FORGE_BEATS.map((b, i) => (
                    <li key={b.n} className={`transition-opacity duration-500 ${i === view.beat ? 'opacity-100' : 'opacity-35 max-md:hidden'}`}>
                      <div className="flex items-baseline gap-3">
                        <span className={`label ${i === view.beat ? 'text-acid' : 'text-bone/60'}`}>{b.n}</span>
                        <span className={`serif leading-[1.05] ${i === view.beat ? 'text-[clamp(26px,2.4vw,40px)]' : 'text-[18px]'}`}>{b.t}</span>
                      </div>
                      <div className={`grid transition-[grid-template-rows] duration-500 ${i === view.beat ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                        <p className="overflow-hidden mono text-[12.5px] leading-[1.7] text-bone/75 pl-8 pt-1">{b.d}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="max-md:bg-[#0b0b0c]/85 max-md:p-4">
                  <div className="flex gap-1.5 mb-5">
                    {SILICON_STEPS.map((x, i) => (
                      <span key={i} className={`h-[3px] flex-1 transition-colors duration-500 ${i <= view.step ? 'bg-acid' : 'bg-bone/20'}`} title={x.k} />
                    ))}
                  </div>
                  <div key={view.step} className="si-step">
                    <span className="label text-acid">{String(view.step + 1).padStart(2, '0')} · {step.k}</span>
                    <p className="aside-l mt-2">{step.t}</p>
                    <p className={`mono text-[12.5px] leading-[1.7] text-bone/75 mt-3 ${lastStep ? 'max-md:hidden' : ''}`}>{step.d}</p>
                  </div>
                  {lastStep && (
                    <ul className="si-uses mt-5 grid gap-[7px] border-t border-bone/20 pt-4">
                      <li className="label-s text-bone/50 mb-1">How Open SIM uses it</li>
                      {SILICON_USES.map(u => (
                        <li key={u.b} className="grid grid-cols-[86px_1fr] gap-3 mono text-[11px] max-md:text-[10px] leading-[1.5]">
                          <span className="text-acid uppercase">{u.b}</span>
                          <span className="text-bone/75">{u.u}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-between items-end gap-4">
              <span className="label-s text-bone/45 max-md:hidden">{open ? 'Drag to turn · hover a part' : 'Drag to turn · click for a new key'}</span>
              {/* the live readout stays mounted (the scene writes into it); it hides once the board opens */}
              <span className={`mono text-[11px] tracking-[0.06em] px-3 py-2 border border-acid/60 text-acid bg-[#0b0b0c]/70 transition-opacity duration-500 ${open ? 'opacity-0 absolute right-[var(--pad)]' : ''}`}>
                <span className="inline-block w-2 h-2 bg-acid mr-2 align-middle" />
                <span ref={hud}>…</span>
              </span>
              {open && (
                <span className="label-s text-bone/45 text-right max-w-[46ch] max-md:hidden">
                  Board built from a photo of a real Dabao. The die's floorplan is drawn to show its blocks, not taken from the masks.
                  <span className="inline-flex items-center gap-2 ml-3"><i className="inline-block w-2 h-2 bg-acid" />open design <i className="inline-block w-2 h-2 bg-[#8a8a86] ml-2" />closed</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

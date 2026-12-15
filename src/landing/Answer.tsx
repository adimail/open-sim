import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ANSWERS, INDUSTRIES } from '../lib/content'
import { gsap, reducedMotion, ScrollTrigger, SCRUB } from '../lib/scroll'
import { Slices } from '../components/Slices'

/**
 * Chapter 7, after the reference's "Answer:" frame: words on every edge (one upside down), and in
 * the middle a serif "Answer:" over a heavy word that the scroll types out letter by letter, then
 * deletes for the next. A photo of each field tears in behind it.
 */
export function Answer() {
  const root = useRef<HTMLElement>(null)
  const word = useRef<HTMLSpanElement>(null)
  const [step, setStep] = useState(0)

  useLayoutEffect(() => {
    const n = ANSWERS.length
    let cur = -1
    const st = ScrollTrigger.create({
      trigger: root.current, start: 'top top', end: 'bottom bottom',
      onUpdate: s => {
        const f = Math.min(n - 1e-4, s.progress * n)
        const i = Math.floor(f), k = f - i
        if (i !== cur) { cur = i; setStep(i) }
        // type in over the first 45%, hold, delete over the last 15%
        const w = ANSWERS[i].word
        const typed = reducedMotion ? w.length : k < 0.45 ? Math.ceil((k / 0.45) * w.length) : k > 0.85 && i < n - 1 ? Math.ceil(((1 - k) / 0.15) * w.length) : w.length
        if (word.current) word.current.textContent = w.slice(0, Math.max(1, typed))
      },
    })
    const ctx = gsap.context(() => {
      if (reducedMotion) return
      gsap.timeline({ scrollTrigger: { trigger: root.current, start: 'top bottom', end: 'top top', scrub: SCRUB } })
        .from('.an-edge', { opacity: 0, stagger: 0.1 })
        .from('.an-frame', { scaleX: 0.3, scaleY: 0.1, ease: 'none' }, 0)
    }, root)
    return () => { st.kill(); ctx.revert() }
  }, [])

  // decode every photo up front, so the first switch to each one doesn't stall on a decode
  useEffect(() => {
    ANSWERS.forEach(a => { const im = new Image(); im.src = a.img; im.decode().catch(() => {}) })
  }, [])

  // each new field: the old photo fades out underneath while the new one fades in on top with a
  // short tear that knits together. GSAP alone owns these photos' opacity (no CSS transition to
  // fight it), so only the chosen photo ever ends up showing.
  const first = useRef(true)
  useLayoutEffect(() => {
    const photos = gsap.utils.toArray<HTMLElement>('.an-photo', root.current)
    photos.forEach((el, i) => {
      gsap.killTweensOf(el)
      if (i === step) return
      if (first.current || reducedMotion) gsap.set(el, { opacity: 0, zIndex: 0, ['--g' as string]: 0 })
      else gsap.to(el, { opacity: 0, ['--g' as string]: 0, zIndex: 0, duration: 0.5, ease: 'power2.out' })
    })
    const cur = photos[step]
    if (first.current || reducedMotion) gsap.set(cur, { opacity: 1, zIndex: 1, ['--g' as string]: 0 })
    else gsap.fromTo(cur, { opacity: 0, zIndex: 1, ['--g' as string]: 0.22 }, { opacity: 1, ['--g' as string]: 0, duration: 0.7, ease: 'power3.out' })
    first.current = false
  }, [step])

  const ind = INDUSTRIES[step]
  return (
    <section ref={root} id="answer" className="relative" style={{ height: reducedMotion ? 'auto' : `${ANSWERS.length * 110}svh` }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        {/* the photo: right of centre on wide screens; on phones at the top of the frame, the answer below it */}
        <div className="absolute aspect-[4/3] left-1/2 -translate-x-1/2 top-[25svh] w-[min(60vw,300px)] md:left-auto md:translate-x-0 md:top-auto md:right-[10vw] md:bottom-[17svh] md:w-[min(22vw,340px)]">
          {/* the photos tear inside this frame, never across the words around it */}
          <div className="absolute inset-0 overflow-hidden">
          {ANSWERS.map((a, i) => (
            <Slices key={a.img} src={a.img} n={14} seed={i + 20} spread={360}
              className="an-photo absolute inset-0 photo" style={{ ['--g' as string]: 0, opacity: i === 0 ? 1 : 0 }} />
          ))}
          </div>
          <span className="coord absolute -top-6 left-0">{String(step + 1).padStart(2, '0')} / {String(ANSWERS.length).padStart(2, '0')} · {ind.name.toUpperCase()}</span>
        </div>

        {/* hairline frame */}
        <div className="an-frame absolute left-[4vw] right-[4vw] md:left-[8vw] md:right-[8vw] top-[22svh] bottom-[22svh] border border-ink/25 pointer-events-none" />

        {/* the edges */}
        <span className="an-edge max-md:hidden absolute left-[3vw] top-1/2 -translate-y-1/2 -rotate-90 origin-center grot text-[clamp(16px,1.6vw,26px)] whitespace-nowrap -translate-x-1/3">Who needs a SIM</span>
        <span className="an-edge max-md:hidden absolute right-[3vw] top-1/2 -translate-y-1/2 rotate-90 origin-center grot text-[clamp(16px,1.6vw,26px)] whitespace-nowrap translate-x-1/3">they can check?</span>
        <span className="an-edge absolute left-1/2 -translate-x-1/2 top-[13svh] grot text-[clamp(14px,1.2vw,19px)]">007 — who it's for</span>
        <span className="an-edge absolute left-1/2 -translate-x-1/2 bottom-[13svh] rotate-180 grot text-[clamp(14px,1.2vw,19px)] whitespace-nowrap">a chip nobody can inspect?</span>

        {/* the answer */}
        <div className="absolute inset-0 flex flex-col items-center justify-end pb-[25svh] md:justify-center md:pb-0 text-center px-[var(--pad)] pointer-events-none">
          <span className="aside-xl leading-[0.9]">Answer:</span>
          <span className="grot font-[900] text-[clamp(38px,6.4vw,124px)] leading-[1] tracking-[-0.03em] flex items-center">
            <span ref={word}>{ANSWERS[0].word}</span>
            <span className="inline-block w-[0.5em] h-[0.78em] bg-ink ml-[0.04em] animate-[blink_1s_steps(1)_infinite]" />
          </span>
          <p key={step} className="mono text-[12.5px] leading-[1.65] max-w-[48ch] mt-6 text-ink-2 an-line">{ANSWERS[step].line}</p>
          <p key={`g${step}`} className="label mt-4 text-mute an-line">{ind.headline}</p>
        </div>
      </div>
    </section>
  )
}

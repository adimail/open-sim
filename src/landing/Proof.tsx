import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { PROOF_CHECKS, VERDICTS } from '../lib/content'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'
import { Oled } from '../components/Oled'
import { Reveal } from '../components/Reveal'

/**
 * A big glossy panel that widens as it scrolls in: the chip's own screen cycling its real
 * verdicts, the five scenarios ticking off, and the official test match.
 */
export function Proof() {
  const panel = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(0)

  useEffect(() => {
    if (reducedMotion) return
    const t = window.setInterval(() => setI(v => (v + 1) % VERDICTS.length), 2200)
    return () => clearInterval(t)
  }, [])

  useLayoutEffect(() => {
    if (reducedMotion || !panel.current) return
    const ctx = gsap.context(() => {
      gsap.fromTo(panel.current, { clipPath: 'inset(8% 10% 8% 10% round 40px)' }, {
        clipPath: 'inset(0% 0% 0% 0% round 28px)', ease: 'none',
        scrollTrigger: { trigger: panel.current, start: 'top 95%', end: 'top 25%', scrub: SCRUB },
      })
      gsap.from('.proof-check', { x: -20, opacity: 0, stagger: 0.12, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: panel.current, start: 'top 60%' } })
    }, panel)
    return () => ctx.revert()
  }, [])

  const v = VERDICTS[i]
  return (
    <section id="proof" className="section pt-0">
      <div className="wrap">
        <div className="grid lg:grid-cols-2 gap-8 items-end mb-[6vh]">
          <Reveal lines={['It works,', <span key="t" className="text-tri">today.</span>]} className="h-xl" />
          <p className="lede lg:justify-self-end">
            A working prototype on the Baochip-1x. It matches the official 3GPP test results exactly, on the chip's own hardware.
          </p>
        </div>

        <div ref={panel} className="relative rounded-[28px] iris overflow-hidden min-h-[640px] p-5 md:p-10 grid lg:grid-cols-[1fr_1.1fr_0.9fr] gap-6 items-stretch">
          {/* live verdict */}
          <div className="glass rounded-[22px] p-6 flex flex-col">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-mute">The chip's own screen</span>
              <span className="flex items-center gap-2 text-[11px] text-mute"><span className="live-dot" />Live</span>
            </div>
            <div className="mt-6 flex-1 grid place-items-center">
              <AnimatePresence mode="wait">
                <motion.div key={i} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.02 }} transition={{ duration: 0.35 }}>
                  <Oled lines={v.lines} tone={v.tone} />
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="mt-6 flex items-center justify-between">
              <span className="h-s">{v.label}</span>
              <span className="flex gap-1">{VERDICTS.map((_, k) => <span key={k} className={`h-1 rounded-full transition-all duration-500 ${k === i ? 'w-6 bg-orange' : 'w-2 bg-ink/15'}`} />)}</span>
            </div>
          </div>

          {/* a chip, floating */}
          <div className="relative hidden lg:grid place-items-center">
            <ChipArt />
          </div>

          {/* checks */}
          <div className="flex flex-col gap-4">
            <div className="glass rounded-[22px] p-6">
              <div className="text-[12px] text-mute">Scenarios on the real chip</div>
              <div className="text-[88px] leading-[0.9] tracking-[-0.06em] font-medium mt-2">5<span className="text-olive">/5</span></div>
              <ul className="mt-5 grid gap-2.5">
                {PROOF_CHECKS.map(c => (
                  <li key={c.t} className="proof-check flex items-center gap-3 text-[13px]">
                    <span className="grid place-items-center w-5 h-5 rounded-full bg-ok/15 text-ok text-[11px]">✓</span>{c.t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="glass rounded-[22px] p-6 grid grid-cols-2 gap-4">
              <div><div className="text-[40px] tracking-[-0.05em] font-medium leading-none">41</div><div className="text-[12px] text-mute mt-1">chip tests</div></div>
              <div><div className="text-[40px] tracking-[-0.05em] font-medium leading-none">39</div><div className="text-[12px] text-mute mt-1">network tests</div></div>
              <div className="col-span-2 text-[12px] text-mute border-t border-ink/10 pt-3">Plus 10 rounds of login, replay and fake on the chip: all correct.</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/** A glossy chip rendered in CSS: the die, its pins and a slow light sweep. */
function ChipArt() {
  return (
    <div className="chip-art" aria-hidden="true">
      <div className="chip-pins chip-pins-x" />
      <div className="chip-pins chip-pins-y" />
      <div className="chip-body">
        <div className="chip-die">
          <div className="chip-grid" />
          <span className="chip-label mono">BAOCHIP-1X</span>
        </div>
        <div className="chip-sweep" />
      </div>
    </div>
  )
}

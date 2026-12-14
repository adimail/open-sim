import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useInView } from 'motion/react'
import { LIFECYCLE } from '../lib/content'
import { Reveal } from '../components/Reveal'

const HEX = '0123456789abcdef'
const rand = (n: number) => Array.from({ length: n }, () => HEX[(Math.random() * 16) | 0]).join('')
const TEST_KEY = '465b5ce8b199b49faa5f0a2ee238a6bc' // public 3GPP test key

/** 32 hex cells: the key itself. It is never shown: each stage shows what may be seen at that point. */
function KeyCells({ stage, sealed }: { stage: number; sealed: string }) {
  const [noise, setNoise] = useState(rand(32))
  useEffect(() => {
    if (stage !== 0) return
    const t = setInterval(() => setNoise(rand(32)), 70)
    return () => clearInterval(t)
  }, [stage])

  const cells = Array.from({ length: 32 }, (_, i) => {
    switch (stage) {
      case 0: return { c: noise[i], cls: 'text-signal' }                     // TRNG churning
      case 1: return { c: sealed[i], cls: 'text-ultra' }                     // only the sealed copy leaves
      case 2: return { c: i < 6 ? '3f9a1c'[i] : '·', cls: i < 6 ? 'text-fg' : 'text-[var(--mute)]' }
      case 3: return { c: i < 6 ? '3f9a1c'[i] : '·', cls: i < 6 ? 'text-ok' : 'text-[var(--mute)]' }
      default: return { c: TEST_KEY[i], cls: 'text-[var(--mute)]' }          // back to the public test key
    }
  })
  return (
    <div className="grid grid-cols-8 md:grid-cols-16 gap-1.5">
      {cells.map((x, i) => (
        <div key={i} className={`aspect-[3/4] grid place-items-center border border-[var(--line)] rounded-[4px] font-mono text-lg md:text-xl transition-colors duration-500 ${x.cls}`}>
          {x.c}
        </div>
      ))}
    </div>
  )
}

export function Lifecycle() {
  const [stage, setStage] = useState(0)
  const [auto, setAuto] = useState(true)
  const sealed = useRef(rand(32)).current
  const box = useRef<HTMLDivElement>(null)
  const seen = useInView(box, { amount: 0.4 })

  useEffect(() => {
    if (!auto || !seen) return
    const t = setInterval(() => setStage(s => (s + 1) % LIFECYCLE.length), 2600)
    return () => clearInterval(t)
  }, [auto, seen])

  const cur = LIFECYCLE[stage]
  const caption = [
    '128 bits from the chip\'s TRNG. Shown here as noise: the real key is never displayed.',
    'Illustration of the sealed copy: AES under the operator\'s transport key. Safe to send.',
    'Key check value: the first 3 bytes of AES(Ki, 0…0). Identifies the key, reveals none of it.',
    'Login with the new key: DB 08 … The old key is refused from now on.',
    'Wiped. The SIM is back on the public 3GPP test key, ready for the next card.',
  ][stage]

  return (
    <section id="lifecycle" className="section" data-theme="fog">
      <div className="wrap">
        <div className="head">
          <div className="grid gap-6">
            <p className="eyebrow"><b>05</b> Key lifecycle</p>
            <Reveal className="h-l" lines={['Born in the chip.', <em key="n" className="text-ultra">Never shown.</em>]} />
          </div>
          <p className="lede">
            SIM factories make keys on a PC and mail the operator a file. Open SIM makes its own key
            from the chip's hardware random generator. Only a sealed copy and a fingerprint ever leave.
          </p>
        </div>

        <div ref={box} className="grid gap-8">
          <div className="grid grid-cols-5 border-t border-[var(--fg)]">
            {LIFECYCLE.map((l, i) => (
              <button key={l.k} onClick={() => { setStage(i); setAuto(false) }} className="text-left pt-4 group">
                <div className="h-[2px] -mt-[17px] mb-4 bg-[var(--line)] overflow-hidden">
                  <motion.div className="h-full bg-signal" initial={false} animate={{ width: i < stage ? '100%' : i === stage ? '100%' : '0%' }}
                    transition={{ duration: i === stage && auto ? 2.6 : 0.3, ease: 'linear' }} />
                </div>
                <div className={`font-mono text-[11px] ${i === stage ? 'text-signal' : 'text-[var(--mute)]'}`}>0{i + 1}</div>
                <div className={`font-serif text-2xl md:text-4xl transition-opacity ${i === stage ? '' : 'opacity-35 group-hover:opacity-70'}`}>{l.k}</div>
              </button>
            ))}
          </div>

          <KeyCells stage={stage} sealed={sealed} />

          <AnimatePresence mode="wait">
            <motion.div key={stage} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}
              className="grid md:grid-cols-[auto_1fr_1fr] gap-6 md:gap-12 items-baseline">
              <code className="font-mono text-sm bg-ink text-fog px-3 py-1.5 rounded-md">{cur.cmd}</code>
              <p>{cur.d}</p>
              <p className="text-[var(--mute)] text-sm">{caption}</p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  )
}

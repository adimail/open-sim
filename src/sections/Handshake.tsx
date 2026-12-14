import { useLayoutEffect, useRef, useState } from 'react'
import { gsap, reducedMotion } from '../lib/scroll'
import { CHECKS } from '../lib/content'
import { Scramble } from '../components/Scramble'

// 3GPP TS 35.208 Test Set 1. AUTN = (SQN ⊕ AK) ‖ AMF ‖ MAC.
const RAND = '23553cbe9637a89d218ae64dae47bf35'
const AUTN = '55f328b43577b9b94a9ffac354dfafb3'
const RES = 'a54211d5e3ba50bf'

const X = { net: 110, phone: 450, sim: 790 }
type Step = { from?: keyof typeof X; to?: keyof typeof X; y: number; label: string; hex?: string; check?: number }

const STEPS: Step[] = [
  { from: 'net', to: 'phone', y: 150, label: 'Challenge', hex: `RAND ${RAND.slice(0, 16)}…` },
  { from: 'phone', to: 'sim', y: 225, label: 'AUTHENTICATE · 00 88 00 81 22', hex: `AUTN ${AUTN.slice(0, 16)}…` },
  ...CHECKS.map((_, i) => ({ y: 300 + i * 58, label: '', check: i })),
  { from: 'sim', to: 'phone', y: 600, label: 'DB 08 · RES · CK · IK', hex: RES },
  { from: 'phone', to: 'net', y: 675, label: 'RES', hex: `${RES}  =  XRES ✓` },
]

export function Handshake() {
  const root = useRef<HTMLElement>(null)
  const [step, setStep] = useState(reducedMotion ? STEPS.length : 0)

  useLayoutEffect(() => {
    if (reducedMotion) return
    const ctx = gsap.context(() => {
      gsap.timeline({
        scrollTrigger: {
          trigger: root.current, start: 'top top', end: '+=260%', pin: '.hs-pin', scrub: true,
          onUpdate: s => setStep(Math.round(s.progress * (STEPS.length + 0.4))),
        },
      })
    }, root)
    return () => ctx.revert()
  }, [])

  const checkOn = STEPS.findLastIndex((s, i) => i < step && s.check !== undefined)
  const activeCheck = checkOn >= 0 ? STEPS[checkOn].check! : -1

  return (
    <section id="handshake" ref={root} data-theme="fog">
      <div className="hs-pin min-h-screen grid lg:grid-cols-[0.8fr_1.2fr] gap-10 items-center px-[var(--pad)] py-24 max-w-[1500px] mx-auto">
        <div className="grid gap-6 content-center">
          <p className="eyebrow"><b>03</b> The handshake</p>
          <h2 className="h-m">One login, <em className="text-ultra">in slow motion.</em></h2>
          <p className="lede">
            The real values from the 3GPP test set, as the chip computes them with its hardware AES.
            The SIM runs five checks before it says a word.
          </p>
          <ol className="border-t border-[var(--line)]">
            {CHECKS.map((c, i) => (
              <li key={c.k} className={`grid grid-cols-[32px_1fr] py-3 border-b border-[var(--line)] transition-opacity duration-500 ${i <= activeCheck ? 'opacity-100' : 'opacity-30'}`}>
                <span className={`font-mono text-[11px] pt-1 ${i === activeCheck ? 'text-signal' : 'text-[var(--mute)]'}`}>0{i + 1}</span>
                <div>
                  <div className="font-serif text-2xl leading-tight">{c.k}</div>
                  <div className="font-mono text-[11.5px] text-[var(--mute)] mt-1">{c.d}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <svg viewBox="0 0 960 740" className="w-full max-h-[calc(100vh-140px)] text-[var(--fg)]" aria-label="Sequence diagram of one authentication">
          {(Object.entries(X) as [keyof typeof X, number][]).map(([k, x]) => (
            <g key={k}>
              <rect x={x - 90} y={40} width={180} height={52} rx={26} className={k === 'sim' ? 'fill-signal stroke-none' : 'fill-none stroke-current'} />
              <text x={x} y={72} textAnchor="middle" className={`font-serif text-[22px] ${k === 'sim' ? 'fill-white' : 'fill-current'}`}>
                {k === 'net' ? 'Network' : k === 'phone' ? 'Phone' : 'Open SIM'}
              </text>
              <line x1={x} x2={x} y1={92} y2={720} className="stroke-[var(--mute)]" strokeDasharray="2 6" />
            </g>
          ))}
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-current" />
            </marker>
          </defs>
          {STEPS.map((s, i) => {
            const on = i < step
            if (s.check !== undefined) {
              const c = CHECKS[s.check]
              return (
                <g key={i} className="transition-all duration-500" style={{ opacity: on ? 1 : 0, transform: `translateX(${on ? 0 : 20}px)` }}>
                  <rect x={X.sim - 150} y={s.y - 22} width={300} height={44} rx={6} className={s.check === activeCheck ? 'fill-signal/10 stroke-signal' : 'fill-[var(--panel)] stroke-[var(--line)]'} />
                  <text x={X.sim - 136} y={s.y + 5} className="fill-signal font-mono text-[11px]">0{s.check + 1}</text>
                  <text x={X.sim - 108} y={s.y + 6} className="fill-current font-serif text-[19px]">{c.k}</text>
                  <text x={X.sim + 136} y={s.y + 5} textAnchor="end" className="fill-ok font-mono text-[12px]">{on ? '✓' : ''}</text>
                </g>
              )
            }
            const x1 = X[s.from!], x2 = X[s.to!], dir = Math.sign(x2 - x1)
            const len = Math.abs(x2 - x1) - 24
            return (
              <g key={i} style={{ opacity: on ? 1 : 0.0 }} className="transition-opacity duration-300">
                <line x1={x1 + dir * 8} x2={x2 - dir * 12} y1={s.y} y2={s.y} className="stroke-current" strokeWidth={1.5} markerEnd="url(#arrow)"
                  strokeDasharray={len} strokeDashoffset={on ? 0 : len} style={{ transition: 'stroke-dashoffset 0.6s ease' }} />
                <text x={(x1 + x2) / 2} y={s.y - 12} textAnchor="middle" className="fill-current font-mono text-[12px] tracking-wide">{s.label}</text>
                {s.hex && (
                  <foreignObject x={Math.min(x1, x2)} y={s.y + 6} width={Math.abs(x2 - x1)} height={22}>
                    <div className="text-center font-mono text-[11px] text-[var(--mute)]">{on && <Scramble text={s.hex} speed={14} />}</div>
                  </foreignObject>
                )}
              </g>
            )
          })}
        </svg>
      </div>
    </section>
  )
}

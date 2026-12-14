import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { SCENARIOS, type ScenarioId } from '../lib/content'
import { Oled } from '../components/Oled'
import { Reveal } from '../components/Reveal'

const IN_Y: Record<ScenarioId, number> = { identity: 70, login: 165, replay: 260, fake: 355, wrongkey: 450 }
const OUT = {
  read: { y: 120, code: '9000', label: 'Identity read', color: 'var(--fg)' },
  ok: { y: 215, code: 'DB', label: 'Accepted · RES', color: 'var(--color-ok)' },
  sync: { y: 310, code: 'DC', label: 'Replay · sync failure', color: 'var(--color-ultra)' },
  refused: { y: 405, code: '9862', label: 'Refused · bad MAC', color: 'var(--color-signal)' },
} as const
const CX = 600, CY = 260

/** Command-center view: every kind of request flows into the SIM, and it sorts them into verdicts. */
export function Verdicts() {
  const [sel, setSel] = useState(1)
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => setSel(s => (s + 1) % SCENARIOS.length), 3600)
    return () => clearInterval(t)
  }, [auto])

  const cur = SCENARIOS[sel]
  const out = OUT[cur.outcome]
  const tone = cur.outcome === 'ok' ? 'ok' : cur.outcome === 'read' ? 'plain' : 'bad'

  return (
    <section id="verdicts" className="section" data-theme="ink">
      <div className="wrap">
        <div className="head">
          <div className="grid gap-6">
            <p className="eyebrow"><b>04</b> Attacks</p>
            <Reveal className="h-l" lines={['Everything flows in.', <em key="e" className="text-signal">Only the truth gets out.</em>]} />
          </div>
          <p className="lede">
            Real networks, recorded challenges, fake base stations and impostors all reach the same chip.
            It sorts them with two checks: is the MAC right, and is the sequence number new?
          </p>
        </div>

        <div className="overflow-x-auto -mx-[var(--pad)] px-[var(--pad)]">
          <svg viewBox="0 0 1200 520" className="w-full min-w-[860px] text-[var(--fg)]" aria-label="Flow from requests to verdicts through the SIM">
            {SCENARIOS.map((s, i) => {
              const y = IN_Y[s.id], on = i === sel
              const d = `M 250 ${y} C 420 ${y}, 420 ${CY}, ${CX - 100} ${CY}`
              return (
                <g key={s.id} className="cursor-pointer" onClick={() => { setSel(i); setAuto(false) }}>
                  <path d={d} className="fill-none transition-all duration-500" stroke={on ? OUT[s.outcome].color : 'var(--line)'} strokeWidth={on ? 2 : 1} />
                  {on && <path d={d} className="fill-none flow" stroke={OUT[s.outcome].color} strokeWidth={2} strokeDasharray="4 14" />}
                  <circle cx={250} cy={y} r={4} className={on ? 'fill-current' : 'fill-[var(--mute)]'} />
                  <text x={0} y={y - 4} className={`font-mono text-[10px] ${on ? 'fill-signal' : 'fill-[var(--mute)]'}`}>{s.n}</text>
                  <text x={28} y={y - 2} className={`font-serif text-[22px] transition-opacity ${on ? 'fill-current' : 'fill-current opacity-40'}`}>{s.name}</text>
                  <text x={28} y={y + 16} className="fill-[var(--mute)] font-mono text-[10px]">{s.attack}</text>
                </g>
              )
            })}

            {(Object.keys(OUT) as (keyof typeof OUT)[]).map(k => {
              const o = OUT[k], on = k === cur.outcome
              const d = `M ${CX + 100} ${CY} C 780 ${CY}, 780 ${o.y}, 950 ${o.y}`
              return (
                <g key={k}>
                  <path d={d} className="fill-none transition-all duration-500" stroke={on ? o.color : 'var(--line)'} strokeWidth={on ? 2 : 1} />
                  {on && <path d={d} className="fill-none flow" stroke={o.color} strokeWidth={2} strokeDasharray="4 14" />}
                  <text x={968} y={o.y + 4} className="font-mono text-[26px] transition-opacity" fill={o.color} opacity={on ? 1 : 0.3}>{o.code}</text>
                  <text x={968} y={o.y + 24} className="fill-[var(--mute)] font-mono text-[10px] uppercase tracking-[0.12em]" opacity={on ? 1 : 0.5}>{o.label}</text>
                </g>
              )
            })}

            {/* The SIM: a core of rotating dots, like a radar that judges. */}
            <g>
              <circle cx={CX} cy={CY} r={98} className="fill-[var(--bg)] stroke-[var(--line)]" />
              <g className="spin" style={{ transformOrigin: `${CX}px ${CY}px` }}>
                {Array.from({ length: 72 }, (_, i) => {
                  const a = (i / 72) * Math.PI * 2, r = 82 + (i % 3) * 5
                  return <circle key={i} cx={CX + Math.cos(a) * r} cy={CY + Math.sin(a) * r} r={i % 6 === 0 ? 2 : 1.1} fill={i % 9 === 0 ? out.color : 'currentColor'} opacity={0.25 + (i % 4) * 0.18} />
                })}
              </g>
              <g className="spin-rev" style={{ transformOrigin: `${CX}px ${CY}px` }}>
                {Array.from({ length: 36 }, (_, i) => {
                  const a = (i / 36) * Math.PI * 2
                  return <circle key={i} cx={CX + Math.cos(a) * 58} cy={CY + Math.sin(a) * 58} r={1.2} className="fill-current" opacity={0.4} />
                })}
              </g>
              <text x={CX} y={CY - 4} textAnchor="middle" className="fill-current font-serif text-[30px]">Open SIM</text>
              <text x={CX} y={CY + 18} textAnchor="middle" className="fill-[var(--mute)] font-mono text-[10px] tracking-[0.14em]">MAC · SQN</text>
            </g>
          </svg>
        </div>

        {/* Index of the five scenarios, and the one in focus. */}
        <div className="grid grid-cols-5 border-t border-[var(--line)] mt-10">
          {SCENARIOS.map((s, i) => (
            <button key={s.id} onClick={() => { setSel(i); setAuto(false) }}
              className={`text-left pt-4 pb-2 pr-4 border-t-2 -mt-px transition-colors ${i === sel ? 'border-signal' : 'border-transparent'}`}>
              <div className={`font-mono text-[11px] ${i === sel ? 'text-signal' : 'text-[var(--mute)]'}`}>{s.n}</div>
              <div className="font-serif text-xl md:text-2xl leading-tight">{s.name}</div>
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div key={cur.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35 }}
            className="grid md:grid-cols-[1fr_1fr_auto] gap-8 mt-10 items-start">
            <div className="grid gap-3 font-mono text-[12.5px]">
              <div><span className="text-[var(--mute)]">SEND  </span>{cur.send}</div>
              <div><span className="text-[var(--mute)]">REPLY </span><span style={{ color: out.color }}>{cur.reply}</span></div>
            </div>
            <p className="text-[var(--mute)] max-w-[46ch]">{cur.meaning}</p>
            <div className="grid gap-2 justify-items-end">
              <Oled lines={cur.oled} tone={tone} />
              <span className="font-mono text-[10px] tracking-[0.14em] text-[var(--mute)]">THE CHIP'S OWN SCREEN</span>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  )
}

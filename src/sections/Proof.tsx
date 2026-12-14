import { LIMITS, VECTORS, WHY } from '../lib/content'
import { Reveal, Rise } from '../components/Reveal'
import { Scramble } from '../components/Scramble'

const COUNTS = [
  { n: '41/41', d: 'Laptop tests: the chip\'s own Rust files, compiled for the laptop' },
  { n: '39/39', d: 'Python tests, including "Python AUTN = Rust AUTN"' },
  { n: '5/5', d: 'Scenarios on the real board, Pi → USB → Dabao' },
  { n: '10×', d: 'Stress rounds of login, replay and fake: all correct, 30 OLED updates' },
]

export function Proof() {
  return (
    <section id="proof" className="section" data-theme="fog">
      <div className="wrap">
        <div className="head">
          <div className="grid gap-6">
            <p className="eyebrow"><b>07</b> Proof</p>
            <Reveal className="h-l" lines={['Same bytes as', <em key="s" className="text-ultra">the standard.</em>]} />
          </div>
          <p className="lede">
            3GPP publishes test values for Milenage. On the real chip, with its hardware AES, Open SIM
            reproduces Test Set 1 exactly.
          </p>
        </div>

        <div className="grid lg:grid-cols-[1.3fr_1fr] gap-14">
          <Rise className="border-t border-[var(--fg)]">
            <div className="grid grid-cols-[110px_1fr] py-3 font-mono text-[10px] tracking-[0.14em] text-[var(--mute)] uppercase border-b border-[var(--line)]">
              <span>3GPP TS 35.208</span><span>Test Set 1 · output of the chip</span>
            </div>
            {VECTORS.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] py-3.5 border-b border-[var(--line)] items-baseline">
                <span className="font-mono text-[12px] text-[var(--mute)] whitespace-pre">{k}</span>
                <Scramble text={v} className="font-mono text-[15px] md:text-[18px] tracking-wide break-all" />
              </div>
            ))}
          </Rise>

          <Rise className="grid grid-cols-2 gap-px bg-[var(--line)] border border-[var(--line)] self-start" stagger={0.06}>
            {COUNTS.map(c => (
              <div key={c.n} className="corners bg-[var(--bg)] p-6 grid gap-3 content-between min-h-[190px]">
                <div className="font-serif text-6xl">{c.n}</div>
                <p className="text-[var(--mute)] text-sm">{c.d}</p>
              </div>
            ))}
          </Rise>
        </div>

        {/* Why this chip */}
        <div className="mt-32">
          <Reveal className="h-m mb-10" lines={['Why the Baochip-1x']} />
          <Rise className="border-t border-[var(--fg)]">
            <div className="grid grid-cols-3 gap-6 py-3 font-mono text-[10px] tracking-[0.14em] uppercase text-[var(--mute)] border-b border-[var(--line)]">
              <span>A trustworthy SIM needs</span><span>Commercial SIM chip</span><span>Baochip-1x</span>
            </div>
            {WHY.map(([need, closed, open]) => (
              <div key={need} className="grid grid-cols-3 gap-6 py-4 border-b border-[var(--line)] items-baseline">
                <span className="font-serif text-xl md:text-2xl">{need}</span>
                <span className="text-[var(--mute)] line-through decoration-[var(--line)]">{closed}</span>
                <span className="text-ultra font-medium">{open}</span>
              </div>
            ))}
          </Rise>
        </div>

        {/* Honest limits */}
        <Rise className="mt-32 grid md:grid-cols-[1fr_2fr] gap-10">
          <div>
            <p className="eyebrow mb-4"><b>●</b> Honest limits</p>
            <p className="font-serif text-4xl leading-none">Inspectable is <em>not</em> unhackable.</p>
          </div>
          <ul className="grid sm:grid-cols-2 gap-x-10">
            {LIMITS.map((l, i) => (
              <li key={l} className="py-4 border-t border-[var(--line)] grid grid-cols-[28px_1fr] text-[15px]">
                <span className="font-mono text-[11px] text-[var(--mute)] pt-1">0{i + 1}</span>{l}
              </li>
            ))}
          </ul>
        </Rise>
      </div>
    </section>
  )
}

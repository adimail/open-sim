import { Reveal, Rise } from '../components/Reveal'

/** One box in the topology. Coordinates are in the SVG's 1200 × 460 space. */
function Node({ x, y, w, h, title, sub, rows, hot }: {
  x: number; y: number; w: number; h: number; title: string; sub: string; rows?: string[]; hot?: boolean
}) {
  return (
    <g transform={`translate(${x},${y})`}>
      <rect width={w} height={h} rx="10" className={hot ? 'fill-signal/10 stroke-signal' : 'fill-[var(--panel)] stroke-current opacity-90'} strokeWidth="1" />
      <text x="18" y="30" className="fill-current font-serif text-[24px]">{title}</text>
      <text x="18" y="50" className="fill-[var(--mute)] font-mono text-[10px] tracking-[0.14em] uppercase">{sub}</text>
      {rows?.map((r, i) => (
        <g key={r} transform={`translate(18,${72 + i * 26})`}>
          <rect width={w - 36} height="20" rx="4" className="fill-none stroke-[var(--line)]" />
          <text x="8" y="14" className="fill-current font-mono text-[10.5px]">{r}</text>
        </g>
      ))}
    </g>
  )
}

/** A wire between two boxes with packets flowing both ways along it. */
function Wire({ d, label, sub, lx, ly, color = 'var(--signal)', dur = 2.4 }: {
  d: string; label: string; sub: string; lx: number; ly: number; color?: string; dur?: number
}) {
  return (
    <g>
      <path d={d} className="fill-none stroke-[var(--mute)]" strokeDasharray="2 5" />
      {[0, 0.5].map(o => (
        <circle key={o} r="3.5" fill={color}>
          <animateMotion dur={`${dur}s`} begin={`${o * dur}s`} repeatCount="indefinite" path={d} />
        </circle>
      ))}
      <circle r="3" className="fill-current opacity-60">
        <animateMotion dur={`${dur}s`} begin={`${dur * 0.25}s`} repeatCount="indefinite" path={d} keyPoints="1;0" keyTimes="0;1" calcMode="linear" />
      </circle>
      <text x={lx} y={ly} textAnchor="middle" className="fill-current font-mono text-[11px] tracking-[0.12em] uppercase">{label}</text>
      <text x={lx} y={ly + 16} textAnchor="middle" className="fill-[var(--mute)] font-mono text-[10px]">{sub}</text>
    </g>
  )
}

export function System() {
  return (
    <section id="system" className="section" data-theme="ink">
      <div className="wrap">
        <div className="head">
          <div className="grid gap-6">
            <p className="eyebrow"><b>02</b> The system</p>
            <Reveal className="h-l" lines={['A phone, a network', <>and <em className="text-signal">one honest chip.</em></>]} />
          </div>
          <p className="lede">
            A Raspberry Pi plays both the phone and the private network's authentication centre.
            It talks to the SIM with the same APDUs a phone sends over the gold contacts. The verdict is drawn
            by the chip itself, on its own screen.
          </p>
        </div>

        <Rise>
          <div className="overflow-x-auto -mx-[var(--pad)] px-[var(--pad)]">
            <svg viewBox="0 0 1200 470" className="w-full min-w-[860px] text-[var(--fg)]" aria-label="System diagram: browser, Raspberry Pi, Dabao SIM, OLED">
              <Node x={0} y={150} w={200} h={150} title="Browser" sub="Operator's bench" rows={['Detect · Issue', 'Register · Verify']} />
              <Node x={300} y={60} w={290} h={330} title="Raspberry Pi 4B" sub="Network + phone"
                rows={['network.py   auth centre', 'milenage.py  RAND · AUTN', 'sim_link.py  the phone', 'dashboard.py Flask bench', 'trace.py     plain English', 'no keys stored, only KCV']} />
              <Node x={690} y={40} w={300} h={370} title="Dabao" sub="Baochip-1x · the SIM" hot
                rows={['shell       PID 1', '  └ lends one page →', 'sim-vault   PID 2', '  K · Milenage · TRNG', '  SQN · keystore', 'hardware AES-128', 'refuses 9862 · DC']} />
              <Node x={1060} y={170} w={140} h={110} title="OLED" sub="SSD1306" />
              <text x={1080} y={260} className="fill-ok font-mono text-[12px]">LOGIN OK</text>

              <Wire d="M 200 225 L 300 225" label="LAN" sub="websocket" lx={250} ly={196} color="var(--color-ultra)" dur={2} />
              <Wire d="M 590 225 L 690 225" label="USB" sub="APDUs, 2 ms/char" lx={640} ly={196} dur={1.6} />
              <Wire d="M 990 225 L 1060 225" label="I2C" sub="PB11 / PB12" lx={1025} ly={196} color="var(--color-ok)" dur={1.2} />
              <text x="840" y="440" textAnchor="middle" className="fill-[var(--mute)] font-mono text-[10px] tracking-[0.14em]">KEY NEVER LEAVES THIS BOX IN THE CLEAR</text>
            </svg>
          </div>
        </Rise>

        <Rise className="grid md:grid-cols-3 gap-px bg-[var(--line)] mt-20 border border-[var(--line)]" stagger={0.08}>
          {[
            ['Pi as the network', 'Builds each challenge with a fresh SQN, checks RES, verifies resync tokens. Like a real HSS/UDM, it holds a copy of K.'],
            ['Pi as the phone', 'Sends SELECT, READ BINARY and AUTHENTICATE over USB serial, one character every 2 ms so the console never floods.'],
            ['Dabao as the SIM', 'Two Xous processes. The vault holds the key; the shell only forwards lines and draws the verdict.'],
          ].map(([t, d]) => (
            <div key={t} className="bg-[var(--bg)] p-8">
              <h3 className="font-serif text-3xl mb-3">{t}</h3>
              <p className="text-[var(--mute)]">{d}</p>
            </div>
          ))}
        </Rise>
      </div>
    </section>
  )
}

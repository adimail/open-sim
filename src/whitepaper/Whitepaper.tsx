import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  CREDITS, GAPS, LIMITS, NEEDS, PROTOCOL, QUICKSTART, REPO, ROADMAP, SCENARIOS, STATIONS, VECTORS, WHY, WP_TOC,
} from '../lib/content'
import { gsap, reducedMotion, ScrollTrigger, scrollTo } from '../lib/scroll'
import { Oled } from '../components/Oled'
import { Thermal } from '../components/Thermal'
import { CheckFlow, LayerStack, Lifecycle, LoginSequence } from './Diagrams'
import { usePageReady } from '../lib/ready'

/** The long read: a calm page with a sticky table of contents and a reading-progress bar. */
/** The whitepaper page, loaded on its own: no three.js, no landing chapters. */
export default function Whitepaper() {
  usePageReady()
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string>(WP_TOC[0].id)

  useLayoutEffect(() => {
    const sts = WP_TOC.map(t => ScrollTrigger.create({
      trigger: `#${t.id}`, start: 'top 40%', end: 'bottom 40%', onToggle: s => { if (s.isActive) setActive(t.id) },
    }))
    const prog = ScrollTrigger.create({
      trigger: root.current, start: 'top top', end: 'bottom bottom',
      onUpdate: s => { if (bar.current) bar.current.style.transform = `scaleX(${s.progress})` },
    })
    const ctx = gsap.context(() => {
      if (reducedMotion) return
      gsap.from('.wp-in', { yPercent: 110, duration: 1.2, ease: 'expo.out', stagger: 0.07, delay: 0.1 })
      gsap.from('.wp-fade', { opacity: 0, y: 14, duration: 1, ease: 'expo.out', stagger: 0.06, delay: 0.4 })
    }, root)
    return () => { sts.forEach(s => s.kill()); prog.kill(); ctx.revert() }
  }, [])

  return (
    <div ref={root}>
      <div ref={bar} className="fixed left-0 right-0 top-0 h-[2px] origin-left wp-bar z-[60]" style={{ transform: 'scaleX(0)' }} />

      <header className="relative px-[var(--pad)] pt-[20vh] pb-[10vh] overflow-hidden border-b border-ink">
        <Thermal className="absolute right-[8vw] top-[16vh] w-[9vw] min-w-[60px] aspect-square" hot={[0.1, 0.9]} heat={0.8} seed={71} />
        <Thermal className="absolute right-[22vw] top-[42vh] w-[4vw] min-w-[34px] aspect-square max-md:hidden" hot={[0.9, 0.1]} heat={0.6} seed={72} />
        <span className="stag-mark absolute right-[4vw] bottom-[-4vw] w-[34vw] text-ink/[0.07]" aria-hidden="true" />
        <div className="relative wrap grid lg:grid-cols-[1.4fr_1fr] gap-12 items-end">
          <div>
            <div className="wp-fade flex items-center gap-3 mb-8">
              <span className="chip gap-2"><span className="dot" />Whitepaper</span>
              <span className="mono text-[11px] text-mute">v1 · December 2026 · 15 sections</span>
            </div>
            <h1 className="h-xl">
              <span className="split-line"><span className="split-inner wp-in">How Open SIM</span></span>
              <span className="split-line"><span className="split-inner wp-in"><span className="serif normal-case font-normal tracking-normal">works.</span></span></span>
            </h1>
          </div>
          <p className="wp-fade lede">
            The full story behind the landing page: what a SIM does, why its chip matters, how Open SIM refuses attacks, where its key comes from, and what is still missing.
          </p>
        </div>
      </header>

      <div className="px-[var(--pad)] pb-[16vh]">
        <div className="wrap grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)] gap-12 xl:gap-20">
          <aside className="hidden lg:block">
            <nav className="sticky top-32 grid gap-0.5" aria-label="Contents">
              <span className="eyebrow-mute mb-3">Contents</span>
              {WP_TOC.map((t, i) => (
                <button key={t.id} onClick={() => scrollTo(`#${t.id}`, -120)}
                  className={`wp-toc text-left flex gap-3 py-1.5 text-[13px] transition-colors ${active === t.id ? 'text-ink is-on' : 'text-mute hover:text-ink'}`}>
                  <span className="mono text-[11px] w-5 pt-[2px] opacity-60">{String(i + 1).padStart(2, '0')}</span>{t.t}
                </button>
              ))}
            </nav>
          </aside>

          <article className="wp max-w-[820px]">
            <Sec id="abstract" n={1} title="Abstract">
              <p className="wp-lead">
                Every phone and connected device proves who it is to a mobile network with a secret key held on a SIM. Nobody outside a few manufacturers can inspect the chips that hold those keys.
                Open SIM runs the SIM's job on the <b>Baochip-1x</b>, a microcontroller whose design is published down to the RTL. It performs real 3GPP authentication (Milenage), refuses fake networks and replayed challenges, makes its own key from hardware randomness, and shows its own verdict on its own screen.
              </p>
              <p>
                It is built for organisations that run their own private 4G/5G networks (factories, ports, mines, campuses, hospitals, labs) and already choose their own keys, yet still store them on a chip they cannot check.
              </p>
            </Sec>

            <Sec id="sim" n={2} title="What a SIM does">
              <p>
                A SIM is a tiny computer under the gold contacts. It holds a secret key, <b>K</b>, and the operator keeps a copy of the same key. The key never travels over the air. When a device joins the network, five things happen:
              </p>
              <LoginSequence />
              <p>
                The maths is a standard recipe called <b>Milenage</b> (3GPP TS 35.206), built on AES-128. A sequence number (<b>SQN</b>) stops an old challenge from being replayed: the SIM only answers challenges newer than the newest it has seen.
              </p>
            </Sec>

            <Sec id="trust" n={3} title="The trust problem">
              <ul className="wp-list">
                <li><b>SIM chips are closed.</b> A handful of companies make them. Their designs and software are secret, so users, companies and operators must trust the maker.</li>
                <li><b>That trust has been broken before.</b> In 2015, The Intercept reported that the NSA and GCHQ stole SIM keys from Gemalto, the largest SIM maker. In 2019, the Simjacker attack used hidden SMS messages to make some SIMs report a phone's location.</li>
                <li><b>Private networks feel it most.</b> Factories, ports, campuses and labs now run their own 4G/5G and issue their own SIMs. They choose the keys, but still trust a chip they cannot check.</li>
                <li><b>SIMs are becoming software.</b> eSIMs, SoftSIMs and integrated SIMs move the SIM's logic onto general processors. The question becomes which silicon that software runs on, and whether anyone can verify it.</li>
              </ul>
            </Sec>

            <Sec id="baochip" n={4} title="Why the Baochip-1x">
              <p>A SIM's whole job is to guard one secret. On a commercial SIM you trust the vendor's word about the chip doing that. The Baochip-1x lets you check instead.</p>
              <Table head={['What a trustworthy SIM needs', 'Commercial SIM chip', 'Baochip-1x']} rows={WHY.map(r => [r[0], <span className="text-mute">{r[1]}</span>, <b className="font-bold">{r[2]}</b>])} />
              <Callout>The point isn't that this chip is unhackable. It's that every layer a SIM depends on can be inspected.</Callout>
            </Sec>

            <Sec id="inside" n={5} title="Inside the chip">
              <p>Open SIM is a stack of six layers, each one open. The key lives in exactly one of them: its own Xous process, kept apart by the chip's memory protection from the code that reads messages from outside.</p>
              <LayerStack />
            </Sec>

            <Sec id="handshake" n={6} title="The handshake">
              <p>Every challenge from the network runs through the same five checks on the chip, in this order. Only a challenge that passes both gates gets an answer.</p>
              <CheckFlow />
            </Sec>

            <Sec id="attacks" n={7} title="Attacks it refuses">
              <p>The demo plays five scenarios against the real chip. The reply is exactly what a phone's modem would receive; the screen is what the chip itself draws.</p>
              <div className="grid gap-3 my-8">
                {SCENARIOS.map((s, i) => (
                  <div key={s.name} className="grid md:grid-cols-[1fr_auto] gap-5 items-center border border-ink p-5">
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="mono text-[11px] text-mute">{String(i + 1).padStart(2, '0')}</span>
                        <span className="font-bold">{s.name}</span>
                        <span className={`chip h-5 text-[10px] ${s.tone === 'bad' ? 'border-bad/40 text-bad' : s.tone === 'ok' ? 'border-ok/40 text-ok' : ''}`}>{s.tone === 'bad' ? 'Refused' : s.tone === 'ok' ? 'Accepted' : 'Read'}</span>
                      </div>
                      <p className="text-[13px] text-mute mt-2">{s.attack}. {s.meaning}</p>
                      <code className="wp-code-inline mt-3 inline-block">{s.reply}</code>
                    </div>
                    <Oled lines={s.oled} tone={s.tone} className="oled-sm w-[180px]" />
                  </div>
                ))}
              </div>
            </Sec>

            <Sec id="lifecycle" n={8} title="Key lifecycle">
              <p>Usually a SIM factory makes each key and sends the operator an encrypted file. Open SIM lets the SIM make its own key, so the key is born where it is used.</p>
              <Lifecycle />
              <Table head={['Rule', 'How']} rows={[
                ['The key is made where it is used', 'Hardware TRNG on the Baochip, not on a PC'],
                ['The plain key never crosses the wire', 'Only AES(transport key, K) leaves: one block, like a SIM factory\'s output file'],
                ['The fingerprint reveals nothing', 'A key check value: the first 3 bytes of AES(K, 000…0), the way banks identify keys'],
                ['A broken random generator is caught', 'An all-same output is refused: ERR trng stuck'],
              ]} />
            </Sec>

            <Sec id="bench" n={9} title="The provisioning bench">
              <p>A Raspberry Pi runs the tool an operator would actually use: a bench for issuing Open SIMs, in four stations. The bench stores no keys, only fingerprints.</p>
              <div className="grid sm:grid-cols-2 gap-3 my-8">
                {STATIONS.map((s, i) => (
                  <div key={s.k} className="bg-paper-2 border border-ink p-5 flex flex-col gap-4">
                    <div className="flex items-center justify-between"><span className="font-bold">{i + 1}. {s.k}</span></div>
                    <p className="text-[13px] text-mute">{s.d}</p>
                    <Oled lines={s.oled} tone="plain" className="oled-sm" />
                  </div>
                ))}
              </div>
              <p>The screen text is written by the chip, from what the chip itself just did. The bench can't make the SIM claim it passed.</p>
            </Sec>

            <Sec id="proof" n={10} title="Proof">
              <p>Both implementations, the chip's Rust and the network's Python, reproduce <b>3GPP TS 35.208 Test Set 1</b> exactly. On the real chip, with its hardware AES, the challenge returns <code className="wp-code-inline">DB08 A54211D5E3BA50BF …</code>.</p>
              <Table mono head={['Value', 'Test Set 1']} rows={VECTORS.map(v => [v[0], v[1]])} />
              <ul className="wp-list">
                <li><b>41 of 41</b> laptop tests of the chip's own source files, including the full key lifecycle.</li>
                <li><b>39 of 39</b> Python tests, including "Python AUTN = Rust AUTN" and the whole provisioning bench.</li>
                <li><b>10 rounds</b> of login, replay and fake on the chip, all correct, 30 screen updates.</li>
              </ul>
            </Sec>

            <Sec id="fit" n={11} title="Where it fits">
              <p>SIMs are already everywhere in robotics, logistics, IoT and healthcare, and every one is a sealed box from a vendor. These are the gaps Open SIM closes today:</p>
              <Table head={['Gap today', 'Why it matters', 'Open SIM', 'Status']} rows={GAPS.map(g => [<b className="font-bold">{g[0]}</b>, <span className="text-mute">{g[1]}</span>, g[2], <span className="chip h-5 text-[10px] whitespace-nowrap">{g[3]}</span>])} />
              <p>And what each field still needs before it can deploy:</p>
              <Table head={['Needed', 'Robotics', 'Logistics', 'IoT', 'Health', 'Effort']} center rows={NEEDS.map(n => [n[0], ...n.slice(1, 5).map(d => <span className={d === '●●' ? 'text-magenta' : d === '●' ? 'text-ink' : 'text-mute'}>{d}</span>), <span className="text-mute whitespace-nowrap">{n[5]}</span>])} />
              <p className="text-[13px] text-mute">●● key need · ● useful · – not needed.</p>
              <Callout>We start with robotics and industrial IoT on private 5G. These customers already run their own network and issue their own SIMs, so they need the fewest new pieces.</Callout>
            </Sec>

            <Sec id="limits" n={12} title="Honest limits">
              <div className="grid gap-2 my-6">
                {LIMITS.map(([k, d]) => (
                  <div key={k} className="grid md:grid-cols-[220px_1fr] gap-2 md:gap-6 border-t border-line pt-4 pb-2">
                    <span className="font-bold text-[14px]">{k}</span>
                    <span className="text-[14px] text-mute">{d}</span>
                  </div>
                ))}
              </div>
            </Sec>

            <Sec id="roadmap" n={13} title="Roadmap">
              <ol className="grid gap-3 my-6">
                {ROADMAP.map((r, i) => (
                  <li key={r.phase} className="grid grid-cols-[72px_1fr] gap-4 border border-ink p-5">
                    <span className={`stencil text-[30px] font-[800] leading-none ${['text-ink', 'text-magenta', 'text-violet', 'text-mute'][i]}`}>{r.phase}</span>
                    <div>
                      <div className="flex flex-wrap items-center gap-3"><span className="font-bold">{r.t}</span><span className="chip h-5 text-[10px]">{r.status}</span></div>
                      <p className="text-[13px] text-mute mt-1.5">{r.d}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Sec>

            <Sec id="try" n={14} title="Try it yourself">
              <p>Everything runs from the repository. The full guide, with checks and troubleshooting, is in <a className="wp-link" href={`${REPO}/blob/master/SETUP.md`} target="_blank" rel="noreferrer">SETUP.md</a>.</p>
              <ol className="grid gap-2 my-6">
                {QUICKSTART.map((q, i) => (
                  <li key={q.t} className="grid md:grid-cols-[1fr_1.3fr] gap-2 md:gap-6 items-center bg-paper-2 border border-ink px-4 py-3">
                    <span className="text-[14px]"><span className="mono text-[11px] text-mute mr-3">{i + 1}</span>{q.t}</span>
                    <code className="mono text-[12px] text-ink/80">{q.c}</code>
                  </li>
                ))}
              </ol>
              <p>The chip speaks a one-line text protocol over USB:</p>
              <pre className="wp-pre">{PROTOCOL.map(([a, b]) => `> ${a}\n${b}`).join('\n\n')}</pre>
            </Sec>

            <Sec id="credits" n={15} title="Prior art and credits">
              <p>Open SIM software exists, and microcontrollers already act as SIMs, but always on chips nobody can inspect. This work stands on:</p>
              <Table head={['Project', 'What it is']} rows={CREDITS.map(c => [c[2] ? <a className="wp-link" href={c[2]} target="_blank" rel="noreferrer">{c[0]}</a> : c[0], <span className="text-mute">{c[1]}</span>])} />
              <p className="text-[13px] text-mute">Made for the CrossBar Dabao Open Hardware Hackathon. Standards: ISO/IEC 7816-3, ETSI TS 102 221, 3GPP TS 31.102, 3GPP TS 35.206–35.208.</p>
            </Sec>
          </article>
        </div>
      </div>
    </div>
  )
}

function Sec({ id, n, title, children }: { id: string; n: number; title: string; children: ReactNode }) {
  return (
    <section id={id} className="wp-sec">
      <div className="flex items-baseline gap-4 mb-6">
        <span className={`mono text-[12px] ${'text-ink bg-acid px-1'}`}>{String(n).padStart(2, '0')}</span>
        <h2 className="h-m">{title}</h2>
      </div>
      {children}
    </section>
  )
}

function Table({ head, rows, mono, center }: { head: string[]; rows: ReactNode[][]; mono?: boolean; center?: boolean }) {
  return (
    <div className="wp-table-wrap">
      <table className={`wp-table ${mono ? 'is-mono' : ''} ${center ? 'is-center' : ''}`}>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

function Callout({ children }: { children: ReactNode }) {
  return <blockquote className="wp-callout">{children}</blockquote>
}

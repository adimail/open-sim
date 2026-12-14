import { useState } from 'react'
import { PROTOCOL, QUICKSTART, STATIONS } from '../lib/content'
import { Reveal, Rise } from '../components/Reveal'
import { Oled } from '../components/Oled'

function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false)
  return (
    <button
      onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200) }}
      className="font-mono text-[10px] tracking-[0.14em] text-[var(--mute)] hover:text-fg opacity-0 group-hover:opacity-100 transition-opacity">
      {ok ? 'COPIED' : 'COPY'}
    </button>
  )
}

export function Usage() {
  return (
    <section id="usage" className="section" data-theme="ink">
      <div className="wrap">
        <div className="head">
          <div className="grid gap-6">
            <p className="eyebrow"><b>06</b> Use it</p>
            <Reveal className="h-l" lines={['A bench for', <em key="i" className="text-signal">issuing SIMs.</em>]} />
          </div>
          <p className="lede">
            The Pi runs the tool a private-network operator would actually use: four stations, in order.
            Every OLED line below is written by the chip, from what it just did.
          </p>
        </div>

        {/* The four stations of the provisioning bench. */}
        <Rise className="grid md:grid-cols-4 gap-px bg-[var(--line)] border border-[var(--line)]" stagger={0.08}>
          {STATIONS.map((s, i) => (
            <div key={s.k} className="corners bg-[var(--bg)] p-6 grid gap-5 content-between min-h-[320px]">
              <div>
                <div className="font-mono text-[11px] text-signal mb-2">STATION {i + 1}</div>
                <h3 className="font-serif text-4xl mb-3">{s.k}</h3>
                <p className="text-[var(--mute)] text-sm">{s.d}</p>
              </div>
              <Oled lines={splitOled(s.oled)} tone={i === 3 ? 'ok' : 'plain'} className="oled-sm" />
            </div>
          ))}
        </Rise>

        <div className="grid lg:grid-cols-2 gap-10 mt-24">
          {/* Quickstart */}
          <Rise>
            <h3 className="font-serif text-4xl mb-6">Run it in five lines</h3>
            <div className="rounded-xl border border-[var(--line)] overflow-hidden">
              <div className="flex items-center gap-2 px-4 h-10 border-b border-[var(--line)]">
                {[0, 1, 2].map(i => <span key={i} className="w-2.5 h-2.5 rounded-full bg-[var(--line)]" />)}
                <span className="font-mono text-[11px] text-[var(--mute)] ml-3">open-sim · zsh</span>
              </div>
              <ol className="p-5 grid gap-4">
                {QUICKSTART.map((q, i) => (
                  <li key={q.c} className="group">
                    <div className="font-mono text-[11px] text-[var(--mute)]"># {i + 1}. {q.t}</div>
                    <div className="flex justify-between gap-4 font-mono text-[13.5px]">
                      <span><span className="text-signal">$ </span>{q.c}</span>
                      <Copy text={q.c.split('#')[0].trim()} />
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <p className="text-[var(--mute)] text-sm mt-4">No Pi? Everything in <code className="font-mono">pi/</code> runs on a laptop: <code className="font-mono">python login.py --port /dev/cu.usbmodem… all</code></p>
          </Rise>

          {/* Text protocol */}
          <Rise>
            <h3 className="font-serif text-4xl mb-6">One line in, one line out</h3>
            <div className="border-t border-[var(--fg)]">
              {PROTOCOL.map(([send, reply]) => (
                <div key={send} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 py-3.5 border-b border-[var(--line)] font-mono text-[12px]">
                  <span>{send}</span>
                  <span className="text-[var(--mute)] break-words">{reply}</span>
                </div>
              ))}
            </div>
            <p className="text-[var(--mute)] text-sm mt-4">Over USB serial, sent one character every 2 ms. The chip answers in upper-case hex.</p>
          </Rise>
        </div>
      </div>
    </section>
  )
}

/** Fit a station's OLED text onto two 14-character lines, breaking at spaces. */
function splitOled(t: string): [string, string] {
  const words = t.split(' ')
  let a = ''
  while (words.length && (a + ' ' + words[0]).trim().length <= 14) a = (a + ' ' + words.shift()).trim()
  return [a, words.join(' ')]
}

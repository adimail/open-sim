import { useState } from 'react'
import { REPO } from '../lib/content'
import { Reveal } from '../components/Reveal'
import { scrollTo } from '../lib/scroll'

/** The end. "Again" is a replay, and the SIM would refuse it. */
export function Footer() {
  const [tried, setTried] = useState(false)
  return (
    <footer className="section min-h-screen grid content-between" data-theme="ink">
      <div className="wrap w-full flex justify-between eyebrow">
        <span>Open SIM · built for the CrossBar Dabao Open Hardware hackathon</span>
        <span>MCC/MNC 001/01 · test network</span>
      </div>

      <div className="wrap w-full">
        <Reveal as="p" className="h-xl" lines={['Don\'t trust the SIM.', <em key="c" className="text-signal">Check it.</em>]} />
        <div className="flex flex-wrap gap-3 mt-12">
          <a className="btn btn-solid !bg-fog !text-ink !border-fog" href={REPO} target="_blank" rel="noreferrer">Read every line ↗</a>
          <button className="btn !bg-transparent" onClick={() => { setTried(true); setTimeout(() => scrollTo(0), 1400) }}>
            {tried ? 'DC 0E · replay refused. Fine, once more ↺' : 'Watch it again ↺'}
          </button>
        </div>
      </div>

      <div className="wrap w-full grid md:grid-cols-3 gap-6 font-mono text-[11px] text-[var(--mute)] border-t border-[var(--line)] pt-6">
        <span>Rust on Xous · Python on the Pi · AES-128 Milenage</span>
        <span>3GPP TS 31.102 · 33.102 · 35.206 · 35.208</span>
        <span className="md:text-right">Prior art: onomondo-uicc, SIMtrace2, esp32-euicc</span>
      </div>
    </footer>
  )
}

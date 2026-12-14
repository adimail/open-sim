import { Reveal, Rise } from '../components/Reveal'
import './problem.css'

const FACTS = [
  { y: '2015', t: 'SIM keys stolen at the source', d: 'The Intercept reported that the NSA and GCHQ took SIM keys from Gemalto, the largest SIM maker.' },
  { y: '2019', t: 'The SIM turned against its phone', d: 'Simjacker used hidden SMS messages to make some SIMs report the phone\'s location.' },
  { y: 'Now', t: 'Private networks issue their own SIMs', d: 'Factories, ports, campuses and labs choose their own keys, then trust a chip they can\'t check.' },
]

const ASKS = [
  ['What code touches our subscriber keys?', 'All of it is open: Rust, about 650 lines of SIM logic.'],
  ['Does the chip do what its design says?', 'The Baochip-1x is published down to the RTL.'],
  ['Will it refuse a fake base station?', 'Yes, on the chip, and its own screen says so.'],
  ['Can we change it for our network?', 'Change the code, rebuild, reflash. No vendor in the loop.'],
]

export function Problem() {
  return (
    <section className="section problem" data-theme="fog">
      <div className="wrap">
        <div className="facts">
          {FACTS.map(f => (
            <Rise key={f.y} className="fact">
              <div className="fact-y serif">{f.y}</div>
              <hr className="rule" />
              <h3>{f.t}</h3>
              <p>{f.d}</p>
            </Rise>
          ))}
        </div>

        <div className="pivot">
          <p className="eyebrow"><b>●</b> The answer</p>
          <Reveal className="h-l" lines={['Trust was marble.', <em key="m">Now it's math.</em>]} />
          <p className="lede">
            Open SIM runs the SIM's whole job (identity, 3GPP authentication, refusing attackers) on the
            Baochip-1x, a chip whose design anyone can read. Nothing is taken on faith.
          </p>
        </div>

        <Rise className="asks" stagger={0.08} y={24}>
          <div className="asks-row asks-head mono"><span>A private-network operator asks</span><span>Open SIM answers</span></div>
          {ASKS.map(([q, a]) => (
            <div className="asks-row" key={q}><span className="serif">{q}</span><span>{a}</span></div>
          ))}
        </Rise>
      </div>
    </section>
  )
}

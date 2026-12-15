// Diagrams for the whitepaper. Plain SVG/HTML in the site's palette, labelled in words first.
import { CHECKS, LAYERS, LIFECYCLE, LOGIN_STEPS } from '../lib/content'

const V = '#6c5cf2', O = '#ef6f2a', G = '#6b7a23', INK = '#101018', BAD = '#e8496a', MUTE = 'rgba(16,16,24,0.55)'
const font = { fontFamily: 'Inter Variable, sans-serif' }

/** Who talks to whom during a login: device, SIM and network as three lanes. */
export function LoginSequence() {
  const lanes = { device: 90, sim: 300, network: 510 } as const
  const rows = LOGIN_STEPS.map((s, i) => ({ ...s, y: 90 + i * 62 }))
  const from = (who: string) => (who === 'network' ? lanes.network : who === 'sim' ? lanes.sim : lanes.device)
  const to = (who: string, i: number) => (who === 'device' ? lanes.network : who === 'network' ? (i === 1 ? lanes.sim : lanes.device) : i === 3 ? lanes.network : lanes.sim)
  return (
    <figure className="wp-figure">
      <svg viewBox="0 0 600 420" className="w-full h-auto" role="img" aria-label="Login sequence between device, SIM and network">
        <defs>
          {[['arr-sim', V], ['arr-network', O], ['arr-device', G]].map(([id, c]) => <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill={c} /></marker>)}
        </defs>
        {Object.entries(lanes).map(([k, x]) => (
          <g key={k}>
            <rect x={x - 62} y="18" width="124" height="38" rx="19" fill={k === 'sim' ? V : '#fff'} stroke={k === 'sim' ? V : 'rgba(16,16,24,0.15)'} />
            <text x={x} y="42" textAnchor="middle" fontSize="13" fill={k === 'sim' ? '#fff' : INK} style={font}>{k === 'sim' ? 'Open SIM' : k === 'device' ? 'Device' : 'Network'}</text>
            <line x1={x} y1="60" x2={x} y2="400" stroke="rgba(16,16,24,0.12)" strokeDasharray="3 5" />
          </g>
        ))}
        {rows.map((r, i) => {
          const a = from(r.who), b = to(r.who, i)
          const self = a === b
          return (
            <g key={r.t}>
              {self ? (
                <rect x={a - 70} y={r.y - 14} width="140" height="28" rx="14" fill="#ece9fe" />
              ) : (
                <line x1={a} y1={r.y} x2={b + (b > a ? -6 : 6)} y2={r.y} stroke={r.who === 'network' ? O : r.who === 'device' ? G : V} strokeWidth="1.6" markerEnd={`url(#arr-${r.who})`} />
              )}
              <text x={self ? a : (a + b) / 2} y={self ? r.y + 4 : r.y - 8} textAnchor="middle" fontSize="12" fill={INK} style={font}>{i + 1}. {r.t}</text>
            </g>
          )
        })}
      </svg>
      <figcaption>Steps 3 and 4 happen inside the SIM. If the check fails, the network gets no answer at all.</figcaption>
    </figure>
  )
}

/** The five checks inside every challenge, with the two exits that refuse an attack. */
export function CheckFlow() {
  return (
    <figure className="wp-figure">
      <svg viewBox="0 0 640 250" className="w-full h-auto" role="img" aria-label="The five checks the SIM runs on every challenge">
        <defs>
          <marker id="arr2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={INK} /></marker>
          <marker id="arr3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={BAD} /></marker>
        </defs>
        {CHECKS.map((c, i) => {
          const x = 20 + i * 124
          const gate = i === 2 || i === 3
          return (
            <g key={c.k}>
              <rect x={x} y="40" width="104" height="58" rx="14" fill={i === 4 ? V : gate ? '#ffe3cf' : '#fff'} stroke={i === 4 ? V : 'rgba(16,16,24,0.15)'} />
              <text x={x + 52} y="64" textAnchor="middle" fontSize="11" fill={i === 4 ? 'rgba(255,255,255,0.7)' : MUTE} style={font}>{String(i + 1).padStart(2, '0')}</text>
              <text x={x + 52} y="82" textAnchor="middle" fontSize="13" fill={i === 4 ? '#fff' : INK} style={font}>{c.k}</text>
              {i < 4 && <line x1={x + 106} y1="69" x2={x + 122} y2="69" stroke={INK} markerEnd="url(#arr2)" />}
              {gate && (
                <g>
                  <line x1={x + 52} y1="100" x2={x + 52} y2="160" stroke={BAD} strokeDasharray="4 4" markerEnd="url(#arr3)" />
                  <rect x={x + 2} y="166" width="100" height="44" rx="12" fill="#fff" stroke={BAD} />
                  <text x={x + 52} y="185" textAnchor="middle" fontSize="12" fill={BAD} style={font}>{i === 2 ? '98 62' : 'DC · AUTS'}</text>
                  <text x={x + 52} y="200" textAnchor="middle" fontSize="10" fill={MUTE} style={font}>{i === 2 ? 'fake network' : 'replayed'}</text>
                </g>
              )}
            </g>
          )
        })}
        <text x="20" y="24" fontSize="11" fill={MUTE} style={font}>Network challenge → SIM</text>
        <text x="620" y="24" textAnchor="end" fontSize="11" fill={MUTE} style={font}>SIM → answer</text>
      </svg>
      <figcaption>Checks 3 and 4 are the gates. A forged proof leaves at 3, an old challenge at 4.</figcaption>
    </figure>
  )
}

/** The exploded stack: six layers from silicon to the verdict screen. */
export function LayerStack() {
  return (
    <figure className="wp-figure">
      <div className="grid gap-2">
        {LAYERS.map((l, i) => (
          <div key={l.n} className="grid grid-cols-[52px_1fr] md:grid-cols-[52px_220px_1fr] gap-4 items-center rounded-[16px] border border-line bg-white p-4"
            style={{ marginLeft: `${i * 2}%`, marginRight: `${(5 - i) * 2}%`, background: l.name === 'sim-vault process' ? '#ece9fe' : undefined }}>
            <span className="mono text-[11px] text-mute">{l.n}</span>
            <span className="font-medium text-[14px]">{l.name}</span>
            <span className="text-[13px] text-mute col-span-2 md:col-span-1">{l.note}</span>
          </div>
        ))}
      </div>
      <figcaption>Top layer first. The highlighted layer is the only place the key lives.</figcaption>
    </figure>
  )
}

/** Born → sealed → installed → proven → retired, as one line. */
export function Lifecycle() {
  return (
    <figure className="wp-figure">
      <ol className="grid md:grid-cols-5 gap-3 relative">
        <span className="hidden md:block absolute left-[10%] right-[10%] top-[22px] h-px bg-line" aria-hidden="true" />
        {LIFECYCLE.map((s, i) => (
          <li key={s.k} className="relative">
            <span className={`relative z-10 grid place-items-center w-11 h-11 rounded-full text-[13px] font-medium md:mx-auto ${i === 0 ? 'bg-violet text-white' : 'bg-white border border-line'}`}>{i + 1}</span>
            <div className="mt-3 md:text-center">
              <div className="font-medium text-[14px]">{s.k}</div>
              <p className="text-[12px] text-mute mt-1 leading-[1.55]">{s.d}</p>
            </div>
          </li>
        ))}
      </ol>
    </figure>
  )
}

// One small animated illustration per industry. Plain SVG + SMIL/CSS, so they cost nothing to run.
import type { IndustryId } from '../lib/content'

const V = '#6c5cf2', L = '#b9aefc', O = '#ef6f2a', G = '#6b7a23', INK = '#101018', BAD = '#e8496a', OK = G

function Badge({ x, y, tone = 'ok' }: { x: number; y: number; tone?: 'ok' | 'bad' }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-30" y="-11" width="60" height="22" rx="11" fill="#fff" stroke="rgba(16,16,24,0.1)" />
      <circle cx="-18" cy="0" r="3.5" fill={tone === 'ok' ? OK : BAD} />
      <text x="-10" y="3.5" fontSize="9.5" fontFamily="Inter Variable, sans-serif" fill={INK}>{tone === 'ok' ? 'Verified' : 'Refused'}</text>
    </g>
  )
}

/** Mobile robots on a private-5G factory floor. A fake tower at the fence gets refused. */
function Robotics() {
  const paths = [
    'M120 300 C 200 240, 320 330, 420 260 S 520 200, 470 320 S 260 360, 120 300 Z',
    'M180 200 C 260 170, 380 170, 440 210 S 400 280, 300 260 S 160 240, 180 200 Z',
  ]
  return (
    <svg viewBox="0 0 600 440" className="w-full h-full">
      {/* floor grid in perspective */}
      {Array.from({ length: 9 }, (_, i) => <line key={`v${i}`} x1={60 + i * 60} y1="400" x2={210 + i * 22} y2="150" stroke="rgba(16,16,24,0.07)" />)}
      {Array.from({ length: 6 }, (_, i) => { const y = 150 + i * i * 7.5 + i * 15; const w = 180 + i * 50; return <line key={`h${i}`} x1={300 - w} y1={y} x2={300 + w} y2={y} stroke="rgba(16,16,24,0.07)" /> })}
      {/* own 5G tower with rings */}
      <g transform="translate(110 120)">
        {[0, 1, 2].map(i => <circle key={i} r="20" fill="none" stroke={V} strokeWidth="1.2" className="ring-pulse" style={{ animationDelay: `${i * 0.9}s` }} />)}
        <path d="M0 -26 L-10 26 M0 -26 L10 26 M-7 8 H7" stroke={INK} strokeWidth="2" fill="none" />
        <circle cy="-28" r="4" fill={V} />
        <text x="18" y="44" fontSize="10" fill={INK} fontFamily="Inter Variable, sans-serif">Factory's own network</text>
      </g>
      {/* fake tower */}
      <g transform="translate(520 110)">
        <circle r="22" fill="none" stroke={BAD} strokeWidth="1.2" className="ring-pulse" />
        <path d="M0 -24 L-9 22 M0 -24 L9 22" stroke={BAD} strokeWidth="2" fill="none" />
        <text x="-36" y="44" fontSize="10" fill={BAD} fontFamily="Inter Variable, sans-serif">Fake tower</text>
        <path d="M-18 60 L-120 150" stroke={BAD} strokeDasharray="4 5" className="dash-flow" />
        <g transform="translate(-130 160)"><Badge x={0} y={0} tone="bad" /></g>
      </g>
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke={L} strokeDasharray="3 7" />)}
      {[0, 1, 2].map(i => (
        <g key={i}>
          <g>
            <rect x="-22" y="-14" width="44" height="28" rx="8" fill="#fff" stroke={INK} strokeWidth="1.5" />
            <rect x="-8" y="-6" width="16" height="12" rx="2" fill={[V, O, G][i]} />
            <circle cx="-13" cy="15" r="3.5" fill={INK} /><circle cx="13" cy="15" r="3.5" fill={INK} />
            <animateMotion dur={`${11 + i * 3}s`} repeatCount="indefinite" rotate="0" begin={`${-i * 4}s`} path={paths[i % 2]} />
          </g>
        </g>
      ))}
      <g transform="translate(300 412)"><Badge x={0} y={0} /></g>
    </svg>
  )
}

/** A container crossing the world on a dotted map; checkpoints light up as it passes. */
function Logistics() {
  const route = 'M70 300 C 160 180, 260 170, 320 230 S 470 330, 540 170'
  const dots: [number, number][] = []
  for (let x = 30; x < 580; x += 14) for (let y = 70; y < 400; y += 14) {
    const nx = (x - 300) / 280, ny = (y - 235) / 165
    const land = Math.sin(x * 0.021) * Math.cos(y * 0.03) + Math.sin(x * 0.007 + y * 0.012) > 0.25
    if (nx * nx + ny * ny < 1 && land) dots.push([x, y])
  }
  const stops = [[70, 300], [210, 196], [320, 230], [440, 296], [540, 170]]
  return (
    <svg viewBox="0 0 600 440" className="w-full h-full">
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.8" fill="rgba(16,16,24,0.16)" />)}
      <path d={route} fill="none" stroke={L} strokeWidth="2" />
      <path d={route} fill="none" stroke={O} strokeWidth="2" strokeDasharray="6 10" className="dash-flow" />
      {stops.map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <circle r="9" fill="#fff" stroke={G} strokeWidth="1.5" />
          <circle r="4" fill={G} className="blink" style={{ animationDelay: `${i * 0.8}s` }} />
        </g>
      ))}
      <g>
        <rect x="-26" y="-15" width="52" height="30" rx="4" fill={INK} />
        {[-16, -8, 0, 8, 16].map(x => <line key={x} x1={x} y1="-10" x2={x} y2="10" stroke="rgba(255,255,255,0.35)" />)}
        <rect x="12" y="-24" width="20" height="13" rx="3" fill={O} />
        <animateMotion dur="9s" repeatCount="indefinite" path={route} />
      </g>
      <g transform="translate(150 380)"><Badge x={0} y={0} /></g>
      <text x="190" y="384" fontSize="11" fill={INK} fontFamily="Inter Variable, sans-serif">Position signed by the tracker itself</text>
    </svg>
  )
}

/** A wall of meters checking in, in waves; one replayed command is refused. */
function Infra() {
  const cols = 8, rows = 5
  return (
    <svg viewBox="0 0 600 440" className="w-full h-full">
      {Array.from({ length: cols * rows }, (_, i) => {
        const c = i % cols, r = (i / cols) | 0
        const x = 62 + c * 66, y = 62 + r * 66
        const bad = i === 21
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <rect x="-24" y="-24" width="48" height="48" rx="11" fill="#fff" stroke="rgba(16,16,24,0.1)" />
            <rect x="-14" y="-12" width="28" height="11" rx="2" fill={INK} />
            <rect x="-14" y="-12" width="28" height="11" rx="2" fill={bad ? BAD : [V, O, G][c % 3]} className="meter-wave" style={{ animationDelay: `${(c + r) * 0.18}s` }} />
            <circle cx="0" cy="10" r="5" fill="none" stroke="rgba(16,16,24,0.25)" />
            <path d="M0 10 L3 7" stroke={INK} strokeWidth="1.2" />
          </g>
        )
      })}
      <g transform="translate(415 405)"><Badge x={0} y={0} tone="bad" /></g>
      <text x="270" y="409" fontSize="11" fill={INK} fontFamily="Inter Variable, sans-serif">Replayed command</text>
      <g transform="translate(110 405)"><Badge x={0} y={0} /></g>
      <text x="148" y="409" fontSize="11" fill={INK} fontFamily="Inter Variable, sans-serif">Meters checking in</text>
    </svg>
  )
}

/** A heartbeat trace drawn forever, from a device whose identity the hospital can check. */
function Health() {
  const beat = 'M0 0 H40 L52 -8 L60 0 H78 L86 18 L98 -70 L110 30 L120 0 H150 L166 -14 L182 0 H220'
  const ecg = Array.from({ length: 4 }, (_, i) => beat.replace(/^M0 0/, i === 0 ? 'M0 0' : '').replace(/([HL])(-?\d+)/g, (_, c, n) => c === 'H' ? `H${Number(n) + i * 220}` : `${c}${Number(n) + i * 220}`)).join(' ')
  return (
    <svg viewBox="0 0 600 440" className="w-full h-full">
      <g transform="translate(70 80)">
        <rect width="460" height="250" rx="22" fill="#fff" stroke="rgba(16,16,24,0.08)" />
        {Array.from({ length: 10 }, (_, i) => <line key={i} x1={20 + i * 46} y1="20" x2={20 + i * 46} y2="230" stroke="rgba(16,16,24,0.05)" />)}
        <text x="24" y="40" fontSize="11" fill="rgba(16,16,24,0.5)" fontFamily="Inter Variable, sans-serif">Heart rate</text>
        <text x="24" y="86" fontSize="44" fill={INK} fontFamily="Inter Variable, sans-serif" letterSpacing="-2">72<tspan fontSize="13" dx="6" fill="rgba(16,16,24,0.5)">bpm</tspan></text>
        <g transform="translate(-200 160)" clipPath="url(#ecgClip)">
          <path d={ecg} fill="none" stroke={V} strokeWidth="2.4" strokeLinejoin="round" className="ecg" />
        </g>
        <clipPath id="ecgClip"><rect x="200" y="-120" width="460" height="200" /></clipPath>
        <g transform="translate(420 44)">
          <path d="M0 6 C -10 -6, -22 4, 0 20 C 22 4, 10 -6, 0 6 Z" fill={O} className="heart" />
        </g>
      </g>
      <g transform="translate(140 382)"><Badge x={0} y={0} /></g>
      <text x="180" y="386" fontSize="11" fill={INK} fontFamily="Inter Variable, sans-serif">Ward monitor 07 · identity checked on its own chip</text>
    </svg>
  )
}

export function Scene({ id }: { id: IndustryId }) {
  if (id === 'robotics') return <Robotics />
  if (id === 'logistics') return <Logistics />
  if (id === 'iot') return <Infra />
  return <Health />
}

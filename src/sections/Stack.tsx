import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { gsap, reducedMotion } from '../lib/scroll'
import { LAYERS } from '../lib/content'
import './stack.css'

// Isometric projection of a plate point (u, v ∈ [-1, 1]) onto the SVG.
const S = 150, CX = 450, C30 = Math.cos(Math.PI / 6), S30 = 0.5
const P = (u: number, v: number) => [CX + (u - v) * C30 * S, (u + v) * S30 * S] as const
const pts = (...uv: [number, number][]) => uv.map(([u, v]) => P(u, v).join(',')).join(' ')
const rect = (u0: number, v0: number, u1: number, v1: number) => pts([u0, v0], [u1, v0], [u1, v1], [u0, v1])
const line = (u0: number, v0: number, u1: number, v1: number, k?: string | number) => {
  const [x1, y1] = P(u0, v0), [x2, y2] = P(u1, v1)
  return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} />
}

const GAP = 150          // vertical distance between plates when exploded
const TOP = 170          // y of the top plate's centre
const N = LAYERS.length

/** What's drawn on each plate, flat on its surface. */
function Art({ kind }: { kind: string }): ReactNode {
  switch (kind) {
    case 'die': {
      const ls = []
      for (let i = -0.8; i <= 0.81; i += 0.1) { ls.push(line(i, -0.8, i, 0.8, `a${i}`)); ls.push(line(-0.8, i, 0.8, i, `b${i}`)) }
      return <>
        <g className="art-faint">{ls}</g>
        <polygon className="art-hot" points={rect(-0.3, -0.3, 0.1, 0.1)} />
        {[[-0.8, -0.8], [0.6, -0.8], [-0.8, 0.6], [0.6, 0.6]].map(([u, v], i) => <polygon key={i} className="art-solid" points={rect(u, v, u + 0.2, v + 0.2)} />)}
      </>
    }
    case 'kernel':
      return <>
        <polygon points={rect(-0.25, -0.25, 0.25, 0.25)} className="art-solid" />
        <polygon points={rect(-0.55, -0.55, 0.55, 0.55)} />
        {[-0.75, -0.35, 0.05, 0.45].flatMap((u, i) => [
          <polygon key={`t${i}`} points={rect(u, -0.88, u + 0.28, -0.7)} />,
          <polygon key={`b${i}`} points={rect(u, 0.7, u + 0.28, 0.88)} className={i === 1 ? 'art-hot' : ''} />,
        ])}
      </>
    case 'aes': {
      const cells = []
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const u = -0.6 + c * 0.32, v = -0.6 + r * 0.32
        cells.push(<polygon key={`${r}${c}`} points={rect(u, v, u + 0.26, v + 0.26)} className={(r + c) % 5 === 0 ? 'art-hot cell' : 'cell'} />)
      }
      return <>{cells}</>
    }
    case 'vault':
      return <>
        <polygon points={rect(-0.35, -0.35, 0.35, 0.35)} className="art-hot thick" />
        <polygon points={rect(-0.12, -0.05, 0.12, 0.2)} className="art-hot" />
        {line(-0.9, 0, -0.35, 0, 'lend')}
        <polygon points={rect(-0.95, -0.12, -0.7, 0.12)} />
        {[-0.7, -0.45, 0.5, 0.75].map((u, i) => <circle key={i} r="2.4" cx={P(u, 0.75)[0]} cy={P(u, 0.75)[1]} className="dot" />)}
      </>
    case 'files':
      return <>
        <polygon points={rect(-0.18, -0.8, 0.18, -0.45)} className="art-solid" />
        {line(0, -0.45, 0, -0.1, 'f1')}{line(-0.5, -0.1, 0.5, -0.1, 'f2')}
        {line(-0.5, -0.1, -0.5, 0.25, 'f3')}{line(0.5, -0.1, 0.5, 0.25, 'f4')}
        <polygon points={rect(-0.7, 0.25, -0.3, 0.6)} />
        <polygon points={rect(0.3, 0.25, 0.7, 0.6)} className="art-hot" />
      </>
    case 'screen': {
      const rows = []
      for (let i = 0; i < 6; i++) rows.push(line(-0.6 + (i % 2) * 0.1, -0.3 + i * 0.1, 0.4 - (i % 3) * 0.15, -0.3 + i * 0.1, i))
      return <>
        <polygon points={rect(-0.8, -0.45, 0.8, 0.45)} className="art-solid" />
        <g className="art-hot">{rows}</g>
      </>
    }
  }
  return null
}

export function Stack() {
  const root = useRef<HTMLElement>(null)
  const [active, setActive] = useState(-1)

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      const plates = gsap.utils.toArray<SVGGElement>('.plate')
      // Collapsed: plates sit almost on top of each other, like a real card.
      plates.forEach((p, i) => gsap.set(p, { y: TOP + (N - 1) * GAP * 0.5 + (i - (N - 1) / 2) * 10 }))
      if (reducedMotion) {
        plates.forEach((p, i) => gsap.set(p, { y: TOP + i * GAP }))
        gsap.set('.guides, .arc', { opacity: 1 })
        setActive(0)
        return
      }
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: root.current, start: 'top top', end: '+=320%', pin: '.stack-pin', scrub: 0.8,
          onUpdate: s => {
            const p = (s.progress - 0.28) / 0.72
            setActive(p < 0 ? -1 : Math.min(N - 1, Math.floor(p * N)))
          },
        },
      })
      tl.to(plates, { y: (i: number) => TOP + i * GAP, ease: 'power3.inOut', duration: 0.28 }, 0)
        .fromTo('.guides', { opacity: 0 }, { opacity: 1, duration: 0.1 }, 0.18)
        .fromTo('.arc-path', { strokeDashoffset: 1 }, { strokeDashoffset: 0, ease: 'none', duration: 0.72 }, 0.28)
        .fromTo('.arc', { opacity: 0 }, { opacity: 1, duration: 0.05 }, 0.28)
    }, root)
    return () => ctx.revert()
  }, [])

  const corners = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)]
  const bottom = TOP + (N - 1) * GAP

  return (
    <section id="stack" ref={root} className="stack" data-theme="ink">
      <div className="stack-pin">
        <div className="stack-copy">
          <p className="eyebrow"><b>01</b> Inside the SIM</p>
          <h2 className="h-m">Six layers. <em>Every one</em> open to inspection.</h2>
          <ol className="layer-list">
            {LAYERS.map((l, i) => (
              <li key={l.n} className={active === i ? 'on' : ''}>
                <span className="mono n">{l.n}</span>
                <div>
                  <div className="name serif">{l.name}</div>
                  <p className="note">{l.note}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <svg className="stack-svg" viewBox="0 0 900 1080" aria-label="Exploded view of the Open SIM: six layers from silicon to screen">
          <g className="guides">
            {corners.map(([x, y], i) => <line key={i} x1={x} y1={y + TOP} x2={x} y2={y + bottom} />)}
          </g>
          <g className="arc">
            <path className="arc-path" pathLength={1} d={`M 150 ${TOP - 60} C -20 ${TOP + 300}, -40 ${bottom - 200}, 220 ${bottom + 120}`} />
            <text x="18" y={TOP + 400} className="arc-label">ONE APDU IN</text>
            <text x="18" y={TOP + 418} className="arc-label">ONE VERDICT OUT</text>
          </g>
          {LAYERS.map((l, i) => (
            <g key={l.n} className={`plate ${active === i ? 'on' : ''}`}>
              <polygon className="plate-edge" points={pts([-1, -1], [1, -1], [1, 1], [-1, 1])} transform="translate(0,8)" />
              <polygon className="plate-face" points={pts([-1, -1], [1, -1], [1, 1], [-1, 1])} />
              <g className="art"><Art kind={l.kind} /></g>
              <text className="plate-n" x={P(1, -1)[0] + 14} y={P(1, -1)[1] + 4}>{l.n}</text>
            </g>
          ))}
        </svg>
      </div>
    </section>
  )
}

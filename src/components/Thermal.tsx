import { useEffect, useRef, type CSSProperties } from 'react'
import { reducedMotion } from '../lib/scroll'

/*
 * The poster's squares: a heat map seen through a cheap sensor. Mostly acid green, with a hot spot
 * burning lime → orange → magenta → violet from one corner, dithered so every pixel is grain.
 * All squares share one slow loop (about 12 frames a second), and only draw while on screen.
 */

const RAMP = [
  [78, 43, 208], // violet  (hottest)
  [210, 47, 176], // magenta
  [255, 122, 42], // ember
  [220, 255, 58], // lime
  [166, 255, 77], // acid    (cold)
]
const RES = 40

type Sq = { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; img: ImageData; hx: number; hy: number; heat: number; seed: number; on: boolean }
const squares = new Set<Sq>()
let timer = 0
const io = new IntersectionObserver(es => es.forEach(e => {
  for (const s of squares) if (s.cv === e.target) s.on = e.isIntersecting
}))

function paint(s: Sq, t: number) {
  const d = s.img.data
  // the hot spot drifts around its corner
  const hx = s.hx + Math.sin(t * 0.7 + s.seed) * 0.12
  const hy = s.hy + Math.cos(t * 0.55 + s.seed * 2) * 0.12
  const heat = s.heat * (0.9 + Math.sin(t * 0.9 + s.seed) * 0.1)
  for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
    const dx = x / RES - hx, dy = y / RES - hy
    // falloff from the hot spot, warped a little so the edge isn't a perfect circle
    const r = Math.sqrt(dx * dx + dy * dy) + Math.sin((x + y) * 0.35 + t + s.seed) * 0.03
    let v = Math.min(1, Math.max(0, r / heat)) * (RAMP.length - 1)
    // dither: jump to the next colour with probability = the fractional part
    v += Math.random() - 0.5
    const k = Math.max(0, Math.min(RAMP.length - 1, Math.round(v)))
    const c = RAMP[k], i = (y * RES + x) * 4
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255
  }
  s.g.putImageData(s.img, 0, 0)
}

function loop() {
  const t = performance.now() / 1000
  for (const s of squares) if (s.on) paint(s, t)
  timer = window.setTimeout(() => requestAnimationFrame(loop), 80)
}

export function Thermal({ className = '', style, hot = [0.1, 0.9], heat = 0.9, seed = 1, refEl }: {
  className?: string; style?: CSSProperties; hot?: [number, number]; heat?: number; seed?: number
  refEl?: (el: HTMLDivElement | null) => void
}) {
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = cv.current!
    c.width = c.height = RES
    const g = c.getContext('2d')!
    const s: Sq = { cv: c, g, img: g.createImageData(RES, RES), hx: hot[0], hy: hot[1], heat, seed, on: true }
    squares.add(s)
    io.observe(c)
    paint(s, seed)
    if (!timer && !reducedMotion) loop()
    return () => {
      squares.delete(s); io.unobserve(c)
      if (!squares.size) { clearTimeout(timer); timer = 0 }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hot[0], hot[1], heat, seed])
  return (
    <div ref={refEl} className={`thermal ${className}`} style={style} aria-hidden="true">
      <canvas ref={cv} />
    </div>
  )
}

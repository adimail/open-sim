import { useEffect, useRef } from 'react'
import { reducedMotion, ScrollTrigger } from '../lib/scroll'

const WORD = 'OPEN SIM'
/** Three families across the word, left to right: violet, orange, olive. A few shades each. */
const FAMILIES = [['#6c5cf2', '#8f80f7', '#b9aefc'], ['#ef6f2a', '#f58a4b', '#ffb07e'], ['#6b7a23', '#86963a', '#adb86a']]

type P = { sx: number; sy: number; tx: number; ty: number; x: number; y: number; vx: number; vy: number; r: number; c: number }

/** #rrggbb → one 32-bit pixel in the canvas' byte order (RGBA in memory, little-endian). */
const pixel = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return (255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16)
}
const COLOURS = FAMILIES.map(f => f.map(pixel))

/**
 * The page's last word, and the only thing at the bottom: "OPEN SIM" drawn in particles.
 * As it scrolls in, the particles leave the shape of a SIM card and settle into the letters;
 * the cursor pushes them aside and they spring back.
 */
export function OpenSimMark({ id }: { id?: string }) {
  const wrap = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = wrap.current!, cv = canvas.current!
    const g = cv.getContext('2d', { willReadFrequently: true })!
    let parts: P[] = []
    let img: ImageData | null = null, buf: Uint32Array | null = null
    let w = 0, h = 0, dpr = 1, raf = 0, visible = false, progress = reducedMotion ? 1 : 0
    const mouse = { x: -9999, y: -9999 }

    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      w = el.clientWidth; h = el.clientHeight
      cv.width = w * dpr; cv.height = h * dpr
      cv.style.width = `${w}px`; cv.style.height = `${h}px`

      // sample the word from an offscreen canvas
      const off = document.createElement('canvas')
      off.width = w; off.height = h
      const o = off.getContext('2d', { willReadFrequently: true })!
      // fit the word with its final font and spacing applied, both by height and by width
      const setFont = (px: number) => {
        o.font = `600 ${px}px "Inter Variable", system-ui, sans-serif`
        if ('letterSpacing' in o) (o as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${-px * 0.05}px`
      }
      let size = h * 0.78
      for (let k = 0; k < 3; k++) {
        setFont(size)
        const m = o.measureText(WORD)
        const width = (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || m.width)
        size *= Math.min(1, (w * 0.86) / width)
      }
      setFont(size)
      o.textAlign = 'center'; o.textBaseline = 'middle'
      o.fillStyle = '#000'
      o.fillText(WORD, w / 2, h * 0.52)
      const data = o.getImageData(0, 0, w, h).data
      const gap = Math.max(2, Math.round(w / 440))
      const pts: [number, number][] = []
      for (let y = 0; y < h; y += gap) for (let x = 0; x < w; x += gap) if (data[(y * w + x) * 4 + 3] > 128) pts.push([x, y])

      // the SIM card they come from: centred, cut corner, eight contacts
      const cw = Math.min(w * 0.3, h * 0.9 * 1.585), ch = cw / 1.585, cut = cw * 0.14
      const cx = w / 2 - cw / 2, cy = h / 2 - ch / 2
      const card = (): [number, number] => {
        for (;;) {
          const r = Math.random()
          if (r < 0.35) {
            // contacts
            const col = Math.random() < 0.5 ? 0 : 1, row = (Math.random() * 4) | 0
            const px = cx + cw * 0.22 + col * cw * 0.15 + Math.random() * cw * 0.12
            const py = cy + ch * 0.27 + row * ch * 0.12 + Math.random() * ch * 0.09
            return [px, py]
          }
          const x = cx + Math.random() * cw, y = cy + Math.random() * ch
          const edge = Math.min(x - cx, cx + cw - x, y - cy, cy + ch - y)
          const corner = (cx + cw - x) + (y - cy) < cut
          if (corner) continue
          if (r < 0.65 || edge < 3) return [x, y]
        }
      }
      // keep the count bounded so every frame stays cheap; drop a random subset if needed
      const MAX = 16000
      if (pts.length > MAX) {
        for (let i = 0; i < MAX; i++) { const j = i + ((Math.random() * (pts.length - i)) | 0); [pts[i], pts[j]] = [pts[j], pts[i]] }
        pts.length = MAX
      }
      // the word blends violet → orange → olive along its width, with a soft ragged seam
      const colourAt = (u: number) => {
        const v = Math.min(0.999, Math.max(0, u + (Math.random() - 0.5) * 0.14))
        const fam = COLOURS[(v * 3) | 0]
        return fam[(Math.random() * fam.length) | 0]
      }
      parts = pts.map(([tx, ty]) => {
        const [sx, sy] = card()
        return { sx, sy, tx, ty, x: sx, y: sy, vx: 0, vy: 0, r: Math.random(), c: colourAt(tx / w) }
      })
      // one pixel buffer for the whole canvas; each frame writes particles straight into it
      img = g.createImageData(cv.width, cv.height)
      buf = new Uint32Array(img.data.buffer)
    }

    const tick = () => {
      raf = 0
      if (!visible) return
      if (!img || !buf) { raf = requestAnimationFrame(tick); return }
      buf.fill(0)
      const W = cv.width, H = cv.height
      const t = performance.now() / 1000
      const size = Math.max(1, Math.round(Math.max(1.4, w / 700) * dpr))
      for (const p of parts) {
        // each particle leaves the card a little later than the last, then settles into its letter
        const k = Math.min(1, Math.max(0, progress * 1.45 - p.r * 0.45))
        const e = 1 - Math.pow(1 - k, 3)
        const swirl = Math.sin(e * Math.PI) * 60 * (p.r - 0.5)
        let hx = p.sx + (p.tx - p.sx) * e + swirl
        let hy = p.sy + (p.ty - p.sy) * e - Math.sin(e * Math.PI) * 40 * p.r
        // breathing once settled
        hy += Math.sin(t * 1.4 + p.tx * 0.02) * 1.2 * e
        // cursor pushes particles away
        const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy, R = 110
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1, f = (1 - d / R) * 7
          p.vx += (dx / d) * f; p.vy += (dy / d) * f
        }
        p.vx += (hx - p.x) * 0.08; p.vy += (hy - p.y) * 0.08
        p.vx *= 0.78; p.vy *= 0.78
        p.x += p.vx; p.y += p.vy
        const px = (p.x * dpr) | 0, py = (p.y * dpr) | 0
        if (px < 0 || py < 0 || px + size > W || py + size > H) continue
        for (let yy = 0; yy < size; yy++) {
          const row = (py + yy) * W + px
          for (let xx = 0; xx < size; xx++) buf[row + xx] = p.c
        }
      }
      g.putImageData(img, 0, 0)
      raf = requestAnimationFrame(tick)
    }
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(tick) }

    const st = ScrollTrigger.create({
      trigger: el, start: 'top 90%', end: 'bottom bottom',
      onUpdate: s => { if (!reducedMotion) progress = s.progress },
      onToggle: s => { if (s.isActive || s.progress === 1) kick() },
    })
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; kick() })
    io.observe(el)
    const move = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top }
    const leave = () => { mouse.x = mouse.y = -9999 }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    let rt = 0
    const resize = () => { clearTimeout(rt); rt = window.setTimeout(build, 150) }
    window.addEventListener('resize', resize)
    document.fonts.ready.then(() => { build(); kick() })

    return () => {
      cancelAnimationFrame(raf); st.kill(); io.disconnect(); clearTimeout(rt)
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <section ref={wrap} id={id} className="relative h-[clamp(200px,26vw,460px)] mb-[4vh] overflow-hidden">
      <h2 className="sr-only">Open SIM</h2>
      <canvas ref={canvas} className="absolute inset-0" aria-hidden="true" />
    </section>
  )
}

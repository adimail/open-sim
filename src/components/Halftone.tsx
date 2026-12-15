import { useEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { loadImage, seeded } from '../lib/noise'

/**
 * A photo redrawn as a halftone screen on canvas, the way the reference video treats its globe.
 * The parent drives it through `ctl` (usually from a scrubbed GSAP timeline):
 *   appear  0…1  dots fly in from a scatter and settle (0 = gone)
 *   glitch  0…1  rows of dots slip sideways, re-rolled a few times a second
 *   swell   0…1  dots grow until the image turns to a solid disc of ink
 * The cursor pushes dots aside when `repel` is on.
 */
export type HalftoneCtl = { appear: number; glitch: number; swell: number }

export function Halftone({ src, ctl, cell = 9, invert = false, color = '#0e0e0e', repel = true, className = '', style, fit = 'contain' }: {
  src: string; ctl: RefObject<HalftoneCtl>; cell?: number; invert?: boolean; color?: string
  repel?: boolean; className?: string; style?: CSSProperties; fit?: 'contain' | 'cover'
}) {
  const cv = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = cv.current!
    const g = c.getContext('2d')!
    let dots: { x: number; y: number; r: number; row: number; sx: number; sy: number; k: number }[] = []
    let rowOff: number[] = []
    let w = 0, h = 0, dpr = 1, raf = 0, on = false, dead = false, lastRoll = 0, stale = true
    // what the last frame drew, so a still picture isn't redrawn every frame
    let drawn = ''
    let img: HTMLImageElement | null = null
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 }
    const rnd = seeded(7)

    const build = () => {
      if (!img) return
      stale = false; drawn = ''
      dpr = Math.min(2, window.devicePixelRatio || 1)
      w = c.clientWidth; h = c.clientHeight
      if (!w || !h) return
      c.width = w * dpr; c.height = h * dpr
      // draw the image at grid resolution, fitted, and read its tones
      const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell)
      const o = document.createElement('canvas')
      o.width = cols; o.height = rows
      const og = o.getContext('2d', { willReadFrequently: true })!
      const s = fit === 'contain' ? Math.min(cols / img.width, rows / img.height) : Math.max(cols / img.width, rows / img.height)
      const iw = img.width * s, ih = img.height * s
      og.drawImage(img, (cols - iw) / 2, (rows - ih) / 2, iw, ih)
      const d = og.getImageData(0, 0, cols, rows).data
      dots = []
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4
        const a = d[i + 3] / 255
        if (a < 0.1) continue
        let lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        if (invert) lum = 1 - lum
        const r = (1 - lum) * a
        if (r < 0.04) continue
        const ang = rnd() * Math.PI * 2, dist = 0.4 + rnd() * 1.2
        dots.push({
          x: (x + 0.5) * cell, y: (y + 0.5) * cell, r, row: y,
          sx: Math.cos(ang) * dist * w * 0.6, sy: Math.sin(ang) * dist * h * 0.6, k: rnd(),
        })
      }
      rowOff = Array.from({ length: rows }, () => 0)
    }

    const draw = (now: number) => {
      raf = 0
      if (!on || dead) return
      if (stale) build()
      const { appear, glitch, swell } = ctl.current
      // re-roll which rows slip, about eight times a second
      if (glitch > 0 && now - lastRoll > 120) {
        lastRoll = now
        for (let i = 0; i < rowOff.length; i++) {
          const band = Math.floor(i / 3)
          rowOff[i] = Math.sin(band * 12.9898 + now * 0.0007) * 43758.5453 % 1 > 0.55 ? (Math.random() - 0.5) * w * 0.5 : (Math.random() - 0.5) * 6
        }
      }
      mouse.x += (mouse.tx - mouse.x) * 0.2; mouse.y += (mouse.ty - mouse.y) * 0.2
      const key = `${appear}|${glitch}|${swell}|${lastRoll}|${mouse.x.toFixed(1)}|${mouse.y.toFixed(1)}|${w}|${h}`
      if (key === drawn) { raf = requestAnimationFrame(draw); return }
      drawn = key
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      g.fillStyle = color
      g.beginPath()
      const max = cell * 0.62, R = 110
      for (const p of dots) {
        const t = Math.min(1, Math.max(0, appear * 1.5 - p.k * 0.5))
        if (t <= 0) continue
        const e = 1 - Math.pow(1 - t, 3)
        let x = p.x + p.sx * (1 - e) + rowOff[p.row] * glitch
        let y = p.y + p.sy * (1 - e)
        let r = (p.r + (1 - p.r) * swell) * max * (0.4 + 0.6 * e)
        if (repel) {
          const dx = x - mouse.x, dy = y - mouse.y, dd = dx * dx + dy * dy
          if (dd < R * R) {
            const d = Math.sqrt(dd) || 1, f = 1 - d / R
            x += (dx / d) * f * f * 34; y += (dy / d) * f * f * 34; r *= 1 - f * 0.6
          }
        }
        g.moveTo(x + r, y)
        g.arc(x, y, r, 0, Math.PI * 2)
      }
      g.fill()
      raf = requestAnimationFrame(draw)
    }

    const kick = () => { if (on && !raf) raf = requestAnimationFrame(draw) }
    // builds wait until the canvas is near the screen: no work at load for a picture far below
    const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; kick() }, { rootMargin: '50% 0px' })
    io.observe(c)
    const ro = new ResizeObserver(() => { stale = true; kick() })
    ro.observe(c)
    // fingers scroll, they don't hover: a touch would leave the effect stuck where it landed
    const move = (e: PointerEvent) => { if (e.pointerType === 'touch') return; const r = c.getBoundingClientRect(); mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top; if (mouse.x < -999) { mouse.x = mouse.tx; mouse.y = mouse.ty } }
    if (repel) window.addEventListener('pointermove', move)
    loadImage(src).then(im => { img = im; stale = true; kick() })
    return () => { dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); window.removeEventListener('pointermove', move) }
  }, [src, cell, invert, color, repel, fit, ctl])

  return <canvas ref={cv} className={className} style={style} aria-hidden="true" />
}

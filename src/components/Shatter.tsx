import { useEffect, useRef, type RefObject } from 'react'

/**
 * A word drawn as particles that can break apart. Particles are grouped into shards (small cells
 * of the word) that fly together, so it breaks like glass, not like smoke. `ctl.current.p` runs
 * 0 → 1: whole → gone.
 */
export function Shatter({ text, ctl, font = '800 1px "Big Shoulders Stencil Display Variable"', color = '#f2f1ee', className = '', fill = 0.92 }: {
  text: string; ctl: RefObject<{ p: number }>; font?: string; color?: string; className?: string; fill?: number
}) {
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = cv.current!
    const g = c.getContext('2d')!
    let w = 0, h = 0, dpr = 1, raf = 0, on = false, last = -1, stale = true
    let n = 0
    let X = new Float32Array(0), Y = new Float32Array(0), SX = new Float32Array(0), SY = new Float32Array(0), K = new Float32Array(0), R = new Float32Array(0)
    let img: ImageData | null = null, buf: Uint32Array | null = null
    const hex = parseInt(color.slice(1), 16)
    const px = (255 << 24) | ((hex & 255) << 16) | (((hex >> 8) & 255) << 8) | (hex >> 16)

    const build = () => {
      stale = false
      dpr = Math.min(2, window.devicePixelRatio || 1)
      w = c.clientWidth; h = c.clientHeight
      if (!w || !h) return
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
      const W = c.width, H = c.height
      const o = document.createElement('canvas')
      o.width = W; o.height = H
      const og = o.getContext('2d', { willReadFrequently: true })!
      // fit the word to the box
      let size = H * 0.9
      const set = () => { og.font = font.replace(/\b1px\b/, `${size}px`) }
      set()
      const m = og.measureText(text)
      size *= Math.min(1, (W * fill) / m.width)
      set()
      og.textAlign = 'center'; og.textBaseline = 'middle'; og.fillStyle = '#000'
      og.fillText(text, W / 2, H * 0.54)
      const d = og.getImageData(0, 0, W, H).data
      const gap = Math.max(2, Math.round(dpr * 1.5))
      const xs: number[] = [], ys: number[] = []
      for (let y = 0; y < H; y += gap) for (let x = 0; x < W; x += gap) if (d[(y * W + x) * 4 + 3] > 120) { xs.push(x); ys.push(y) }
      n = xs.length
      X = new Float32Array(xs); Y = new Float32Array(ys)
      SX = new Float32Array(n); SY = new Float32Array(n); K = new Float32Array(n); R = new Float32Array(n)
      // shards: every particle in the same cell shares a flight
      const cell = Math.round(26 * dpr)
      const shard = new Map<number, [number, number, number]>()
      for (let i = 0; i < n; i++) {
        const key = Math.floor(X[i] / cell) * 9973 + Math.floor(Y[i] / (cell * 0.7))
        let s = shard.get(key)
        if (!s) {
          const fromLeft = X[i] / W
          s = [(0.3 + Math.random() * 1.4) * W * (0.4 + fromLeft), (Math.random() - 0.35) * H * 2.2, Math.random() * 0.6 + fromLeft * 0.4]
          shard.set(key, s)
        }
        SX[i] = s[0] * (0.95 + Math.random() * 0.1); SY[i] = s[1] + (Math.random() - 0.5) * 30 * dpr; K[i] = s[2]; R[i] = Math.random()
      }
      img = g.createImageData(W, H)
      buf = new Uint32Array(img.data.buffer)
      last = -1
    }

    const draw = () => {
      raf = 0
      if (!on) return
      if (stale) build()
      if (!img || !buf) return
      const p = ctl.current.p
      if (p !== last) {
        last = p
        buf.fill(0)
        const W = c.width, H = c.height, sz = Math.max(1, Math.round(dpr * 1.6))
        for (let i = 0; i < n; i++) {
          const k = Math.min(1, Math.max(0, p * 1.7 - K[i] * 0.7))
          if (k >= 1) continue
          const e = k * k
          if (R[i] < e * 0.9) continue // thinning as it flies
          const x = (X[i] + SX[i] * e) | 0, y = (Y[i] + SY[i] * e + e * e * 160 * dpr) | 0
          if (x < 0 || y < 0 || x + sz >= W || y + sz >= H) continue
          for (let yy = 0; yy < sz; yy++) { const row = (y + yy) * W + x; for (let xx = 0; xx < sz; xx++) buf[row + xx] = px }
        }
        g.putImageData(img, 0, 0)
      }
      raf = requestAnimationFrame(draw)
    }
    // the word is read off a full-size canvas, so it is built only when it's about to be seen
    // (and again if its size or font changes), never at load
    const kick = () => { if (on && !raf) raf = requestAnimationFrame(draw) }
    const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; kick() }, { rootMargin: '50% 0px' })
    io.observe(c)
    const ro = new ResizeObserver(() => { stale = true; kick() })
    ro.observe(c)
    document.fonts.ready.then(() => { stale = true; kick() })
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect() }
  }, [text, font, color, ctl, fill])
  return <canvas ref={cv} className={className} aria-hidden="true" />
}

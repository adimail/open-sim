// Small shared helpers for the site's texture and motion: a grain tile, a seeded random, easing.

/** A tile of monochrome grain, made once, used as `var(--noise)` everywhere. */
export function installNoise(size = 180) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const img = g.createImageData(size, size)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() < 0.5 ? Math.random() * 90 : 160 + Math.random() * 95
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  document.documentElement.style.setProperty('--noise', `url(${c.toDataURL('image/png')})`)
}

/** A deterministic random stream, so slices and scatter look the same on every load. */
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5
    return ((s >>> 0) % 100000) / 100000
  }
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
/** Progress of `p` through the window [a, b], clamped to 0…1. */
export const span = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
export const smooth = (t: number) => t * t * (3 - 2 * t)
export const expoOut = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Load an image and resolve once it can be drawn. */
export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image()
    im.decoding = 'async'
    im.onload = () => res(im)
    im.onerror = rej
    im.src = src
  })
}

export const isTouch = window.matchMedia('(pointer: coarse)').matches

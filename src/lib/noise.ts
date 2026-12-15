// Small shared helpers for the site's texture and motion: a grain tile, a seeded random, easing.

/**
 * Two tiles of monochrome grain, made once at start-up, encoded off the main thread (toBlob):
 *   --noise  grey grain, opaque, for local blends (.grit)
 *   --grain  the same grain as black ink with alpha. Over the page it looks exactly like the grey
 *            tile multiplied in (multiply by v == ink at alpha 1 - v), but needs no blend mode, so
 *            the full-screen film costs the compositor nothing.
 */
export function installNoise(size = 180) {
  const grey = document.createElement('canvas'), ink = document.createElement('canvas')
  grey.width = grey.height = ink.width = ink.height = size
  const gg = grey.getContext('2d')!, gi = ink.getContext('2d')!
  const a = gg.createImageData(size, size), b = gi.createImageData(size, size)
  for (let i = 0; i < a.data.length; i += 4) {
    const v = Math.random() < 0.5 ? Math.random() * 90 : 160 + Math.random() * 95
    a.data[i] = a.data[i + 1] = a.data[i + 2] = v
    a.data[i + 3] = 255
    b.data[i + 3] = 255 - v
  }
  gg.putImageData(a, 0, 0); gi.putImageData(b, 0, 0)
  const root = document.documentElement.style
  grey.toBlob(bl => bl && root.setProperty('--noise', `url(${URL.createObjectURL(bl)})`))
  ink.toBlob(bl => bl && root.setProperty('--grain', `url(${URL.createObjectURL(bl)})`))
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

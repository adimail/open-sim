// The hero's point cloud, built from the stag poster's pixels. Pure number-crunching with no DOM,
// so it runs in a worker (stagPoints.worker.ts) and never stalls the page while it loads; the
// main thread only falls back to it where a worker can't read an image.

export const IW = 691, IH = 919
/** Places in the poster to leave out: its own printed words. (x, y, w, h) in image pixels. */
const SKIP = [[30, 262, 200, 70], [455, 860, 236, 50]]
const EYE = [427, 404]

export type StagPoints = { pos: Float32Array; tone: Float32Array; sim: Float32Array; rnd: Float32Array; n: number }

/** Every attribute the hero's points need, from the poster's RGBA pixels (IW × IH). */
export function buildPoints(d: Uint8ClampedArray, max: number): StagPoints {
  const { pos, tone, n } = sample(d, max)
  const rnd = new Float32Array(n * 4)
  for (let i = 0; i < rnd.length; i++) rnd[i] = Math.random()
  return { pos, tone, sim: simShape(n), rnd, n }
}

const isEye = (x: number, y: number) => (x - EYE[0]) ** 2 + (y - EYE[1]) ** 2 < 81

function sample(d: Uint8ClampedArray, max: number) {
  // How dark each pixel is against the paper, and which pixels belong to the poster's own printed
  // squares (saturated colour), grown by a few pixels to take in their light fringe.
  const N = IW * IH
  const dark = new Float32Array(N), sq = new Uint8Array(N)
  for (let i = 0, y = 0, x = 0; i < N; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    dark[i] = Math.max(0, (0.84 - lum) / 0.84)
    if (Math.max(r, g, b) - Math.min(r, g, b) > 34 && !isEye(x, y)) sq[i] = 1
    if (++x === IW) { x = 0; y++ }
  }
  // grow the squares by GROW px: a horizontal pass then a vertical one (a square brush is separable)
  const GROW = 6, rows = new Uint8Array(N), grown = new Uint8Array(N)
  for (let y = 0; y < IH; y++) {
    let last = -1e9
    for (let x = 0; x < IW; x++) if (sq[y * IW + x]) last = x; else if (x - last <= GROW) rows[y * IW + x] = 1
    last = 1e9
    for (let x = IW - 1; x >= 0; x--) if (sq[y * IW + x]) { last = x; rows[y * IW + x] = 1 } else if (last - x <= GROW) rows[y * IW + x] = 1
  }
  for (let x = 0; x < IW; x++) {
    let last = -1e9
    for (let y = 0; y < IH; y++) if (rows[y * IW + x]) last = y; else if (y - last <= GROW) grown[y * IW + x] = 1
    last = 1e9
    for (let y = IH - 1; y >= 0; y--) if (rows[y * IW + x]) { last = y; grown[y * IW + x] = 1 } else if (last - y <= GROW) grown[y * IW + x] = 1
  }
  // The page draws those squares itself, and they lean with the cursor, so a hole cut where they
  // were printed shows as a paper-coloured gap beside each one. Fill it instead: every covered
  // pixel takes the fur on either side of it along its row, blended, with a little grain.
  for (let y = 0; y < IH; y++) {
    for (let x = 0; x < IW; x++) {
      if (!grown[y * IW + x]) continue
      let x1 = x
      while (x1 < IW && grown[y * IW + x1]) x1++
      const L = x > 0 ? dark[y * IW + x - 1] : -1, R = x1 < IW ? dark[y * IW + x1] : -1
      for (let k = x; k < x1; k++) {
        const t = (k - x + 1) / (x1 - x + 1)
        const v = L < 0 ? R : R < 0 ? L : L + (R - L) * t
        dark[y * IW + k] = Math.max(0, Math.min(1, v * (0.85 + Math.random() * 0.3)))
      }
      x = x1
    }
  }

  // first pass: weigh every pixel by how dark it is against the paper
  const skip = new Uint8Array(N)
  for (const [sx, sy, sw, sh] of SKIP)
    for (let y = sy; y < Math.min(IH, sy + sh); y++) skip.fill(1, y * IW + sx, y * IW + Math.min(IW, sx + sw))
  const w = new Float32Array(N)
  let total = 0
  for (let i = 0; i < N; i++) {
    if (skip[i] || dark[i] < 0.04) continue
    total += w[i] = Math.pow(dark[i], 1.15)
  }
  // second pass: keep each pixel with a chance proportional to its weight, to land near `max`
  const k = max / total
  const pos = new Float32Array(Math.ceil(max * 1.1) * 3), tone = new Float32Array(Math.ceil(max * 1.1))
  let n = 0
  for (let i = 0; i < N && n < tone.length; i++) {
    if (!w[i]) continue
    const x = i % IW, y = (i / IW) | 0, eye = isEye(x, y)
    const kw = w[i] * k
    let c = Math.floor(kw) + (Math.random() < kw % 1 ? 1 : 0)
    while (c-- > 0 && n < tone.length) {
      pos[n * 3] = (x + Math.random() - IW / 2) / IH
      pos[n * 3 + 1] = -(y + Math.random() - IH / 2) / IH
      pos[n * 3 + 2] = (Math.random() - 0.5) * 0.06 + w[i] * 0.04
      tone[n] = eye ? -1 : Math.min(1, w[i] * 1.25) // -1 marks the amber eye
      n++
    }
  }
  return { pos: pos.slice(0, n * 3), tone: tone.slice(0, n), n }
}

/**
 * A full-size SIM, in box units: cut corner, eight contacts in two columns, and a real thickness T,
 * so the edge shows as a wall when the card turns. Face and contacts sit on the front; the edge
 * points run through the depth, with a crisp outline at the front and another at the back.
 */
function simShape(n: number) {
  const W = 0.84, H = 0.53, CUT = 0.11, LIFT = 0.075, T = 0.05
  const inCard = (x: number, y: number) => Math.abs(x) <= W / 2 && Math.abs(y) <= H / 2 && (W / 2 - x) + (H / 2 - y) > CUT
  const pad = (x: number, y: number) => {
    const lx = x + 0.17, ly = y
    if (Math.abs(lx) > 0.14 || Math.abs(ly) > 0.11) return false
    if (Math.abs(lx) < 0.01) return false
    const row = (ly + 0.11) / 0.055
    return row - Math.floor(row) > 0.12
  }
  const out = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, z = T / 2 + (Math.random() - 0.5) * 0.006, kind = 0
    const r = Math.random()
    if (r < 0.3) {
      do { x = -0.31 + Math.random() * 0.28; y = -0.11 + Math.random() * 0.22 } while (!pad(x, y))
      kind = 1
    } else if (r < 0.62) {
      const t = Math.random() * (2 * W + 2 * H)
      if (t < W) { x = -W / 2 + t; y = -H / 2 } else if (t < W + H) { x = W / 2; y = -H / 2 + (t - W) }
      else if (t < 2 * W + H) { x = W / 2 - (t - W - H); y = H / 2 } else { x = -W / 2; y = H / 2 - (t - 2 * W - H) }
      if (!inCard(x, y)) { const s = Math.random(); x = W / 2 - CUT * s; y = H / 2 - CUT * (1 - s) }
      const e = Math.random()
      z = e < 0.35 ? T / 2 : e < 0.7 ? -T / 2 : (Math.random() - 0.5) * T
      kind = 0.5
    } else {
      do { x = (Math.random() - 0.5) * W; y = (Math.random() - 0.5) * H } while (!inCard(x, y) || pad(x, y))
    }
    out[i * 4] = x; out[i * 4 + 1] = y + LIFT; out[i * 4 + 2] = z; out[i * 4 + 3] = kind
  }
  return out
}

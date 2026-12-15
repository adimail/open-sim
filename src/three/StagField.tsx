// The hero: the stag poster rebuilt from its own grain. Every dark speck of the image becomes a
// point; scroll tears the stag into glitch rows and dust, and the dust settles into a SIM card.
//   uP 0.00–0.25  the stag, breathing; the camera leans in
//   uP 0.20–0.60  rows slip sideways like a bad signal; fur blows off as thermal dust
//   uP 0.50–0.85  the dust gathers into a SIM card, contacts burning thermal
//   uP 0.80–1.00  the card turns slowly in space
// The points are laid out in "box units": the height of a DOM box (`box`) that the page also uses
// for the thermal squares, so particles and squares stay locked together.
import { useEffect, useRef, type RefObject } from 'react'
import { BufferGeometry, Float32BufferAttribute, OrthographicCamera, Points, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three'
import { loadImage, isTouch } from '../lib/noise'
import { reducedMotion } from '../lib/scroll'
import { asset } from '../lib/paths'

const SRC = asset('img/stag-poster.jpg')
const IW = 691, IH = 919
/** Places in the poster to leave out: its own printed words. (x, y, w, h) in image pixels. */
const SKIP = [[30, 262, 200, 70], [455, 860, 236, 50]]
const EYE = [427, 404]

async function sample(max: number) {
  const im = await loadImage(SRC)
  const c = document.createElement('canvas')
  c.width = IW; c.height = IH
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(im, 0, 0, IW, IH)
  const d = g.getImageData(0, 0, IW, IH).data
  const pos: number[] = [], tone: number[] = []

  // How dark each pixel is against the paper, and which pixels belong to the poster's own printed
  // squares (saturated colour), grown by a few pixels to take in their light fringe.
  const N = IW * IH
  const dark = new Float32Array(N), sq = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]
    const x = i % IW, y = (i / IW) | 0
    const lum = (0.299 * r + 0.587 * gg + 0.114 * b) / 255
    dark[i] = Math.max(0, (0.84 - lum) / 0.84)
    const eye = Math.hypot(x - EYE[0], y - EYE[1]) < 9
    if (Math.max(r, gg, b) - Math.min(r, gg, b) > 34 && !eye) sq[i] = 1
  }
  const GROW = 6, grown = new Uint8Array(N)
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    if (!sq[y * IW + x]) continue
    for (let yy = Math.max(0, y - GROW); yy <= Math.min(IH - 1, y + GROW); yy++)
      for (let xx = Math.max(0, x - GROW); xx <= Math.min(IW - 1, x + GROW); xx++) grown[yy * IW + xx] = 1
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
  const cand: number[] = []
  let total = 0
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    if (SKIP.some(([sx, sy, sw, sh]) => x >= sx && x < sx + sw && y >= sy && y < sy + sh)) continue
    const eye = Math.hypot(x - EYE[0], y - EYE[1]) < 9
    const dk = dark[y * IW + x]
    if (dk < 0.04) continue
    const w = Math.pow(dk, 1.15)
    cand.push(x, y, w, eye ? 1 : 0)
    total += w
  }
  // second pass: keep each pixel with a chance proportional to its weight, to land near `max`
  const k = max / total
  for (let j = 0; j < cand.length; j += 4) {
    const w = cand[j + 2] * k
    let n = Math.floor(w) + (Math.random() < w % 1 ? 1 : 0)
    while (n-- > 0) {
      const u = (cand[j] + Math.random() - IW / 2) / IH
      const v = -(cand[j + 1] + Math.random() - IH / 2) / IH
      pos.push(u, v, (Math.random() - 0.5) * 0.06 + cand[j + 2] * 0.04)
      tone.push(cand[j + 3] ? -1 : Math.min(1, cand[j + 2] * 1.25)) // -1 marks the amber eye
    }
  }
  return { pos: new Float32Array(pos), tone: new Float32Array(tone), n: tone.length }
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

const vert = /* glsl */ `
  attribute vec3 aPos;
  attribute float aTone;
  attribute vec4 aSim;
  attribute vec4 aRnd;
  uniform float uP, uTime, uBuild, uScale, uPR;
  uniform vec2 uCenter, uMouse, uView;
  varying vec4 vCol;

  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  vec3 thermal(float t) {
    vec3 a = vec3(0.65, 1.0, 0.30), b = vec3(0.86, 1.0, 0.23), c = vec3(1.0, 0.48, 0.16), d = vec3(0.82, 0.18, 0.69), e = vec3(0.31, 0.17, 0.82);
    if (t < 0.25) return mix(a, b, t / 0.25);
    if (t < 0.5) return mix(b, c, (t - 0.25) / 0.25);
    if (t < 0.75) return mix(c, d, (t - 0.5) / 0.25);
    return mix(d, e, (t - 0.75) / 0.25);
  }

  void main() {
    vec3 p = aPos;
    float tone = aTone;
    bool eye = tone < 0.0;

    // breathing at rest
    p.xy += (aRnd.xy - 0.5) * 0.0025 * sin(uTime * 1.2 + aRnd.z * 40.0);

    // glitch: rows slip sideways, harder in the middle of the tear
    float gl = smoothstep(0.16, 0.36, uP) * (1.0 - smoothstep(0.5, 0.66, uP));
    float row = floor((p.y + 0.5) * 46.0);
    float tick = floor(uTime * 9.0);
    float hit = step(0.62, hash(row * 1.7 + tick * 0.13));
    p.x += (hash(row + 3.1) - 0.5) * 0.55 * gl * hit;
    p.x += (hash(row * 7.3 + tick) - 0.5) * 0.03 * gl;

    // dust: the fur bursts outward from the stag's own centre, every way at once, top first, so
    // the cloud stays where the stag stood rather than blowing off to one side
    float dust = smoothstep(0.0, 1.0, clamp((uP - 0.24) * 3.2 - aRnd.x * 0.9 + (p.y + 0.5) * 0.4, 0.0, 1.0));
    vec2 out2 = p.xy + (aRnd.xy - 0.5) * 0.5;
    out2 = out2 / max(length(out2), 0.001);
    float reach = 0.18 + aRnd.y * 0.62;
    p.xy += dust * (out2 * reach + vec2(sin(aRnd.z * 20.0 + uTime * 0.6), cos(aRnd.w * 17.0 + uTime * 0.5)) * 0.06);
    p.z += dust * (aRnd.x - 0.5) * 0.8;

    // gather into the SIM, each point a beat after the last
    float m = smoothstep(0.0, 1.0, clamp((uP - 0.5) / 0.3 * 1.5 - aRnd.z * 0.5, 0.0, 1.0));
    vec3 s = aSim.xyz;
    // the card turns in space once formed
    float turn = smoothstep(0.72, 1.0, uP);
    float ang = -0.55 + turn * 0.9 + sin(uTime * 0.35) * 0.08;
    float tilt = 0.32 - turn * 0.18 + cos(uTime * 0.3) * 0.04;
    s.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * s.xz;
    s.yz = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * s.yz;
    float fly = sin(m * 3.14159);
    p = mix(p, s, m) + (aRnd.wzy - 0.5) * fly * 0.35;

    // intro: everything gathers out of a wide cloud
    float b = smoothstep(0.0, 1.0, clamp(uBuild * 1.6 - aRnd.w * 0.6, 0.0, 1.0));
    p = mix(vec3((aRnd.xy - 0.5) * vec2(2.6, 1.6), 0.0), p, b);

    // the camera leans in while the stag is whole
    float zoom = 1.0 + 0.1 * smoothstep(0.0, 0.3, uP) * (1.0 - m);
    // cheap perspective
    p.xy *= zoom / (1.0 - p.z * 0.55);

    vec2 px = uCenter + p.xy * uScale;
    // the cursor parts the grain
    vec2 dm = px - uMouse;
    float dl = length(dm);
    float R = 120.0;
    if (dl < R) px += normalize(dm + 0.0001) * pow(1.0 - dl / R, 2.0) * 46.0;

    gl_Position = vec4(px / (uView * 0.5), 0.0, 1.0);

    // colour: ink on paper; the eye amber; dust and contacts burn thermal
    vec3 ink = vec3(0.055);
    vec3 col = eye ? vec3(0.85, 0.56, 0.12) : ink;
    float a = eye ? 1.0 : (0.25 + tone * 0.7);
    float hot = step(0.86, aRnd.y) * dust * (1.0 - m);
    col = mix(col, thermal(fract(aRnd.z + p.y)), hot);
    if (m > 0.0) {
      vec3 simCol = aSim.w > 0.9 ? thermal(clamp((aSim.x + 0.31) / 0.28 * 0.85 + aRnd.x * 0.15, 0.0, 1.0)) : ink;
      float simA = aSim.w > 0.9 ? 0.95 : aSim.w > 0.4 ? 0.85 : 0.32;
      col = mix(col, simCol, m);
      a = mix(a, simA, m);
    }
    vCol = vec4(col, a * b);

    float size = eye ? 2.4 : (1.0 + tone * 1.1 + aRnd.x * 0.5);
    size = mix(size, aSim.w > 0.4 ? 1.9 : 1.3, m);
    gl_PointSize = size * uPR * zoom * clamp(uScale / 820.0, 0.7, 1.4);
  }
`

const frag = /* glsl */ `
  varying vec4 vCol;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    gl_FragColor = vCol;
  }
`

export function StagField({ progress, box, build }: {
  progress: RefObject<number>; box: RefObject<HTMLElement | null>; build: RefObject<number>
}) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = host.current!
    const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' })
    // phones draw at 1.5x: the points are grain anyway, and it is ~45% fewer pixels than 2x
    const pr = Math.min(isTouch ? 1.5 : 2, window.devicePixelRatio || 1)
    renderer.setPixelRatio(pr)
    renderer.setClearColor(0x000000, 0)
    el.appendChild(renderer.domElement)
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    const scene = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const uniforms = {
      uP: { value: 0 }, uTime: { value: 0 }, uBuild: { value: 0 }, uScale: { value: 800 }, uPR: { value: pr },
      uCenter: { value: new Vector2() }, uMouse: { value: new Vector2(-9e4, -9e4) }, uView: { value: new Vector2(1, 1) },
    }
    const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthTest: false, depthWrite: false })
    let points: Points | null = null
    let disposed = false

    sample(isTouch ? 38000 : 78000).then(({ pos, tone, n }) => {
      if (disposed) return
      const geo = new BufferGeometry()
      geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(n * 3), 3))
      geo.setAttribute('aPos', new Float32BufferAttribute(pos, 3))
      geo.setAttribute('aTone', new Float32BufferAttribute(tone, 1))
      geo.setAttribute('aSim', new Float32BufferAttribute(simShape(n), 4))
      const rnd = new Float32Array(n * 4)
      for (let i = 0; i < rnd.length; i++) rnd[i] = Math.random()
      geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 4))
      points = new Points(geo, mat)
      points.frustumCulled = false
      scene.add(points)
    })

    // size
    let W = 1, H = 1
    const resize = () => {
      W = el.clientWidth; H = el.clientHeight
      renderer.setSize(W, H, false)
      uniforms.uView.value.set(W, H)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    // cursor, eased so the parting glides
    const target = { x: -9e4, y: -9e4 }
    const mouse = { x: -9e4, y: -9e4 }
    const move = (e: PointerEvent) => {
      // a finger is not a cursor: a touch would leave the particles parted where it landed
      if (e.pointerType === 'touch') return
      const r = el.getBoundingClientRect()
      target.x = e.clientX - r.left - W / 2
      target.y = -(e.clientY - r.top - H / 2)
      if (mouse.x < -1e4) { mouse.x = target.x; mouse.y = target.y }
    }
    const leave = () => { target.x = target.y = -9e4; mouse.x = mouse.y = -9e4 }
    window.addEventListener('pointermove', move)
    document.addEventListener('pointerleave', leave)

    let visible = true, raf = 0, last = performance.now()
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) raf = requestAnimationFrame(tick) })
    io.observe(el)

    function tick(now: number) {
      raf = 0
      if (!visible) return
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      uniforms.uTime.value += reducedMotion ? 0 : dt
      uniforms.uP.value += ((progress.current ?? 0) - uniforms.uP.value) * Math.min(1, dt * 8)
      uniforms.uBuild.value = build.current ?? 1
      const b = box.current?.getBoundingClientRect(), r = el.getBoundingClientRect()
      if (b) {
        uniforms.uScale.value = b.height
        uniforms.uCenter.value.set(b.left + b.width / 2 - r.left - W / 2, -(b.top + b.height / 2 - r.top - H / 2))
      }
      if (target.x > -1e4) { mouse.x += (target.x - mouse.x) * 0.18; mouse.y += (target.y - mouse.y) * 0.18 }
      uniforms.uMouse.value.set(mouse.x, mouse.y)
      if (points) renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect()
      window.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', leave)
      points?.geometry.dispose(); mat.dispose(); renderer.dispose()
      renderer.domElement.remove()
    }
  }, [progress, box, build])

  return <div ref={host} className="absolute inset-0" aria-hidden="true" />
}

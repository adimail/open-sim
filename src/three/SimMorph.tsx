// The landing page's centrepiece: one cloud of points that morphs through the story.
//   0 SIM card → 1 sealed black box → 2 opened layer stack → 3 key born in a sealed core → 4 shield.
// Every point keeps its index across shapes, so a morph is each point flying to its new place,
// staggered and swirled. `stage` (a float, 0…4) comes from the scroll.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { gsap, reducedMotion } from '../lib/scroll'

const N = 24000
const R = Math.random

type Shape = Float32Array // N × (x, y, z, highlight)

function make(fill: (put: (x: number, y: number, z: number, h: number) => void, i: number) => void): Shape {
  const out = new Float32Array(N * 4)
  let k = 0
  const put = (x: number, y: number, z: number, h: number) => { out[k * 4] = x; out[k * 4 + 1] = y; out[k * 4 + 2] = z; out[k * 4 + 3] = h }
  for (k = 0; k < N; k++) fill(put, k)
  return out
}

/* ---- 0: a SIM card standing up, cut corner, eight gold-style contacts ---- */
const CW = 3.3, CH = 2.1, CUT = 0.5
const inCard = (x: number, y: number) =>
  Math.abs(x) <= CW / 2 && Math.abs(y) <= CH / 2 && (CW / 2 - x) + (CH / 2 - y) > CUT
function inPads(x: number, y: number) {
  const lx = x + 0.35, ly = y
  if (Math.abs(lx) > 0.62 || Math.abs(ly) > 0.52) return false
  if (Math.abs(lx) < 0.07) return false
  const row = (ly + 0.52) / 0.26
  return row - Math.floor(row) > 0.14
}
function sim(): Shape {
  return make(put => {
    const r = R()
    if (r < 0.42) {
      let x = 0, y = 0
      do { x = -0.97 + R() * 1.24; y = -0.52 + R() * 1.04 } while (!inPads(x, y))
      put(x, y, 0.03, 1)
    } else if (r < 0.6) {
      // outline, walked around the card
      const t = R() * (2 * CW + 2 * CH)
      let x: number, y: number
      if (t < CW) { x = -CW / 2 + t; y = -CH / 2 }
      else if (t < CW + CH) { x = CW / 2; y = -CH / 2 + (t - CW) }
      else if (t < 2 * CW + CH) { x = CW / 2 - (t - CW - CH); y = CH / 2 }
      else { x = -CW / 2; y = CH / 2 - (t - 2 * CW - CH) }
      if (!inCard(x, y)) { const s = R(); x = CW / 2 - CUT * s; y = CH / 2 - CUT * (1 - s) }
      put(x, y, (R() - 0.5) * 0.03, 0.55)
    } else {
      let x = 0, y = 0
      do { x = (R() - 0.5) * CW; y = (R() - 0.5) * CH } while (!inCard(x, y) || inPads(x, y))
      put(x, y, (R() - 0.5) * 0.05, 0)
    }
  })
}

/* ---- 1: a sealed black box: a cube with dense edges ---- */
function cube(): Shape {
  const s = 1.25
  return make(put => {
    if (R() < 0.38) {
      const axis = (R() * 3) | 0, a = R() < 0.5 ? -s : s, b = R() < 0.5 ? -s : s, t = (R() * 2 - 1) * s
      const p = axis === 0 ? [t, a, b] : axis === 1 ? [a, t, b] : [a, b, t]
      put(p[0], p[1], p[2], 0.8)
    } else {
      const face = (R() * 6) | 0, u = (R() * 2 - 1) * s, v = (R() * 2 - 1) * s, w = face % 2 ? s : -s
      const p = face < 2 ? [w, u, v] : face < 4 ? [u, w, v] : [u, v, w]
      put(p[0], p[1], p[2], 0)
    }
  })
}

/* ---- 2: the box opened: six plates lifted apart, seen at an angle ---- */
function stack(): Shape {
  const rot = new THREE.Euler(0.62, -0.68, 0)
  const v = new THREE.Vector3()
  return make(put => {
    const layer = (R() * 6) | 0
    const y = -1.55 + layer * 0.62
    const size = 2.3 - layer * 0.12
    let x: number, z: number, h: number
    if (R() < 0.45) {
      const t = R() * 4, s = size / 2, q = (t % 1) * size - s
      ;[x, z] = t < 1 ? [q, -s] : t < 2 ? [s, q] : t < 3 ? [q, s] : [-s, q]
      h = layer === 3 ? 1 : 0.5
    } else {
      x = (R() - 0.5) * size; z = (R() - 0.5) * size
      h = layer === 3 ? 0.7 : 0
    }
    v.set(x, y, z).applyEuler(rot)
    put(v.x, v.y, v.z, h)
  })
}

/* ---- 3: the key born in a sealed core: a dense spark inside a lattice shell and an orbit ---- */
function core(): Shape {
  return make(put => {
    const r = R()
    if (r < 0.26) {
      const v = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(Math.pow(R(), 0.6) * 0.42)
      put(v.x, v.y, v.z, 1)
    } else if (r < 0.82) {
      const rad = 1.5
      const lines = R() < 0.5
      const a = lines ? (((R() * 12) | 0) / 12) * Math.PI * 2 : R() * Math.PI * 2
      const lat = lines ? (R() - 0.5) * Math.PI : (((R() * 7) | 0) - 3) * 0.4
      put(Math.cos(lat) * Math.cos(a) * rad, Math.sin(lat) * rad, Math.cos(lat) * Math.sin(a) * rad, 0.25)
    } else {
      const a = R() * Math.PI * 2, rad = 2.15 + (R() - 0.5) * 0.05
      const v = new THREE.Vector3(Math.cos(a) * rad, 0, Math.sin(a) * rad).applyEuler(new THREE.Euler(1.15, 0, 0.35))
      put(v.x, v.y, v.z, a < 0.5 ? 1 : 0.45)
    }
  })
}

/* ---- 4: a shield with a check mark ---- */
const halfW = (y: number) => (y > 0.25 ? 1.35 : 1.35 * Math.sqrt(Math.max(0, (y + 1.95) / 2.2)))
function shield(): Shape {
  const check = [[-0.62, 0.02], [-0.16, -0.48], [0.72, 0.58]]
  return make(put => {
    const r = R()
    if (r < 0.3) {
      // rim
      const y = -1.95 + R() * 3.55, side = R() < 0.5 ? -1 : 1
      if (R() < 0.18) put((R() * 2 - 1) * 1.35, 1.6 + Math.sin(R() * Math.PI) * 0.05, 0.05, 1)
      else put(side * halfW(y), y, 0.05, 1)
    } else if (r < 0.52) {
      const seg = R() < 0.36 ? 0 : 1, t = R()
      const [a, b] = [check[seg], check[seg + 1]]
      put(a[0] + (b[0] - a[0]) * t + (R() - 0.5) * 0.1, a[1] + (b[1] - a[1]) * t + (R() - 0.5) * 0.1, 0.32, 0.9)
    } else {
      let x = 0, y = 0
      do { y = -1.95 + R() * 3.55; x = (R() * 2 - 1) * 1.35 } while (Math.abs(x) > halfW(y))
      const w = halfW(y) || 1
      put(x, y, 0.28 * (1 - (x / w) ** 2), 0)
    }
  })
}

const vert = /* glsl */ `
  attribute vec4 aS0; attribute vec4 aS1; attribute vec4 aS2;
  attribute vec4 aS3; attribute vec4 aS4;
  attribute vec4 aRand;
  uniform float uTime, uStage, uPR, uBuild;
  varying vec3 vColor;
  varying float vAlpha;

  vec4 shapeAt(float i) {
    if (i < 0.5) return aS0;
    if (i < 1.5) return aS1;
    if (i < 2.5) return aS2;
    if (i < 3.5) return aS3;
    return aS4;
  }

  const vec3 LAV    = vec3(0.70, 0.66, 0.99);
  const vec3 PEACH  = vec3(1.00, 0.74, 0.56);
  const vec3 SAGE   = vec3(0.76, 0.80, 0.52);
  const vec3 VIOLET = vec3(0.38, 0.30, 0.93);
  const vec3 ORANGE = vec3(0.94, 0.42, 0.15);
  const vec3 OLIVE  = vec3(0.42, 0.48, 0.13);
  const vec3 INK    = vec3(0.10, 0.09, 0.16);
  const vec3 RED    = vec3(0.93, 0.27, 0.42);

  void main() {
    float i = floor(uStage);
    float f = uStage - i;
    // stagger: each point leaves a little later than the last, so the shape dissolves in a wave
    float t = smoothstep(0.0, 1.0, clamp((f * 1.5 - aRand.x * 0.5), 0.0, 1.0));
    vec4 a = shapeAt(i), b = shapeAt(i + 1.0);
    vec3 p = mix(a.xyz, b.xyz, t);
    float h = mix(a.w, b.w, t);

    // swirl while in flight
    float fly = sin(t * 3.14159);
    float ang = fly * (1.2 + aRand.y * 1.6);
    p.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xz;
    p += (aRand.yzw - 0.5) * fly * 1.6;

    // breathing at rest
    p += (aRand.wxy - 0.5) * 0.025 * sin(uTime * 1.3 + aRand.z * 30.0);

    // build-in: points gather from a wide cloud
    float g = smoothstep(0.0, 1.0, clamp(uBuild * 1.4 - aRand.x * 0.4, 0.0, 1.0));
    p = mix((aRand.zyx - 0.5) * 14.0, p, g);

    // colour: three families, lavender, peach and sage, each deepening to violet, orange and olive on
    // highlights; which family a point belongs to is fixed by its own random number
    float fam = aRand.y;
    vec3 soft = fam < 0.5 ? LAV : fam < 0.78 ? PEACH : SAGE;
    vec3 deep = fam < 0.5 ? VIOLET : fam < 0.78 ? ORANGE : OLIVE;
    vec3 c = mix(soft, deep, clamp(h + aRand.z * 0.25, 0.0, 1.0));
    float dark = 1.0 - clamp(abs(uStage - 1.0), 0.0, 1.0);
    c = mix(c, INK, dark * 0.88);
    if (aRand.w > 0.965) c = mix(c, RED, dark);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.3 + h * 1.4 + aRand.x * 0.8) * uPR * (9.0 / -mv.z);
    vAlpha = (0.55 + h * 0.4) * g;
    vColor = c;
  }
`

const frag = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.2, d));
  }
`

function Cloud({ stage, side }: { stage: RefObject<number>; side: RefObject<number> }) {
  const { gl, size } = useThree()
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const shapes = [sim(), cube(), stack(), core(), shield()]
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3))
    shapes.forEach((s, i) => g.setAttribute(`aS${i}`, new THREE.Float32BufferAttribute(s, 4)))
    const rnd = new Float32Array(N * 4)
    for (let i = 0; i < rnd.length; i++) rnd[i] = R()
    g.setAttribute('aRand', new THREE.Float32BufferAttribute(rnd, 4))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20)
    return g
  }, [])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uStage: { value: 0 }, uPR: { value: gl.getPixelRatio() }, uBuild: { value: 0 } },
  }), [gl])
  const group = useRef<THREE.Group>(null)

  useEffect(() => {
    const tw = gsap.fromTo(mat.uniforms.uBuild, { value: reducedMotion ? 1 : 0 }, { value: 1, duration: 2.6, ease: 'power3.out', delay: 0.2 })
    return () => { tw.kill() }
  }, [mat])

  useFrame((state, dt) => {
    mat.uniforms.uTime.value += dt
    const s = mat.uniforms.uStage
    s.value += (stage.current - s.value) * Math.min(1, dt * 5)
    const g = group.current
    if (!g) return
    // slide to the side the copy isn't on; centre on narrow screens
    const wide = size.width > 860
    // centred (the last screen): lift it above the copy and shrink a little
    const centred = 1 - Math.min(1, Math.abs(side.current))
    const tx = wide ? side.current * 2.05 : 0
    const ty = wide ? centred * 1.2 : 1.15
    g.position.x += (tx - g.position.x) * Math.min(1, dt * 3)
    g.position.y += (ty - g.position.y) * Math.min(1, dt * 3)
    const sc = wide ? 1 - centred * 0.3 : 0.58
    g.scale.setScalar(g.scale.x + (sc - g.scale.x) * Math.min(1, dt * 3))
    // slow turn, tilt toward the cursor
    const rx = -0.12 + state.pointer.y * 0.12
    const ry = Math.sin(state.clock.elapsedTime * 0.25) * 0.35 + state.pointer.x * 0.3 - 0.25
    g.rotation.x += (rx - g.rotation.x) * 0.05
    g.rotation.y += (ry - g.rotation.y) * 0.05
  })

  return (
    <group ref={group}>
      <points geometry={geo} material={mat} />
    </group>
  )
}

export function SimMorph({ stage, side }: { stage: RefObject<number>; side: RefObject<number> }) {
  // stop rendering while the story is off screen
  const box = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(true)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting))
    if (box.current) io.observe(box.current)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={box} className="w-full h-full">
      <Canvas frameloop={on ? 'always' : 'never'} dpr={[1, 2]} camera={{ position: [0, 0, 8.5], fov: 38, near: 0.1, far: 100 }} gl={{ antialias: true, alpha: true }}>
        <Cloud stage={stage} side={side} />
      </Canvas>
    </div>
  )
}

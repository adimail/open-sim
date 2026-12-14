// The hero: a SIM card standing in fog like a temple, built from ~60k points.
// Vertical rods of light rise from it (the columns), dust rains through them, the gold contact
// pad glows orange. Scrolling (progress 0 → 1) blows it apart into a cloud of bytes.
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { gsap, LOOP_EVENT, reducedMotion } from '../lib/scroll'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

const W = 4.2, D = 2.64          // card footprint (ID-1 ratio 85.6 × 54)
const CUT = 0.45                  // the cut corner every SIM has

function insideCard(x: number, z: number) {
  const hx = W / 2, hz = D / 2
  if (Math.abs(x) > hx || Math.abs(z) > hz) return false
  // cut corner at (+x, -z)
  return (hx - x) + (z + hz) > CUT
}

/** The 8 contacts of a SIM: two columns of four pads around a central gap. */
function insidePads(x: number, z: number) {
  const cx = -1.05, cz = 0.05
  const lx = x - cx, lz = z - cz
  if (Math.abs(lx) > 0.62 || Math.abs(lz) > 0.5) return false
  if (Math.abs(lx) < 0.09) return false            // centre gap
  const row = (lz + 0.5) / 0.25
  return row - Math.floor(row) > 0.12               // gaps between rows
}

type Kind = 0 | 1 | 2 | 3 // card face, contact pad, rod, rain

function build() {
  const pos: number[] = [], rnd: number[] = [], kind: number[] = []
  const push = (x: number, y: number, z: number, k: Kind) => {
    pos.push(x, y, z); kind.push(k)
    rnd.push(Math.random(), Math.random(), Math.random(), Math.random())
  }
  // Card face (with the pad cut out of it).
  for (let i = 0; i < 16000; i++) {
    const x = (Math.random() - 0.5) * W, z = (Math.random() - 0.5) * D
    if (insideCard(x, z) && !insidePads(x, z)) push(x, (Math.random() - 0.5) * 0.06, z, 0)
  }
  // Contact pads, dense.
  for (let i = 0; i < 30000; i++) {
    const x = -1.05 + (Math.random() - 0.5) * 1.3, z = (Math.random() - 0.5) * 1.1
    if (insidePads(x, z)) push(x, 0.035, z, 1)
  }
  // Rods: a grid of columns rising from the card and sinking into the fog below.
  const step = 0.105
  for (let gx = -W / 2; gx <= W / 2; gx += step) {
    for (let gz = -D / 2; gz <= D / 2; gz += step) {
      if (!insideCard(gx, gz) || Math.random() < 0.35) continue
      const up = 0.4 + Math.pow(Math.random(), 1.6) * 2.6
      const n = 14 + ((Math.random() * 22) | 0)
      for (let j = 0; j < n; j++) {
        const t = Math.random()
        const y = Math.random() < 0.42 ? -t * 1.6 : Math.pow(t, 1.7) * up
        push(gx + (Math.random() - 0.5) * 0.012, y, gz + (Math.random() - 0.5) * 0.012, 2)
      }
    }
  }
  // Rain: drifting dust in the same columns, animated in the shader.
  for (let i = 0; i < 9000; i++) {
    const x = Math.round(((Math.random() - 0.5) * W) / step) * step
    const z = Math.round(((Math.random() - 0.5) * D) / step) * step
    if (insideCard(x, z)) push(x, 0, z, 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aRand', new THREE.Float32BufferAttribute(rnd, 4))
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1))
  return g
}

const vert = /* glsl */ `
  attribute vec4 aRand;
  attribute float aKind;
  uniform float uTime, uScroll, uPR, uBuild;
  varying vec3 vColor;
  varying float vAlpha;

  const vec3 ULTRA = vec3(0.17, 0.23, 0.84);
  const vec3 DEEP  = vec3(0.08, 0.10, 0.42);
  const vec3 VIOLET= vec3(0.55, 0.45, 1.0);
  const vec3 SIGNAL= vec3(1.0, 0.36, 0.12);
  const vec3 EMBER = vec3(1.0, 0.55, 0.35);

  void main() {
    vec3 p = position;
    float k = aKind;

    // rain: falls from above the card down through the fog, forever
    if (k > 2.5) {
      float f = fract(aRand.x + uTime * (0.03 + aRand.y * 0.05));
      p.y = 3.2 - f * 4.8;
    }
    // shimmer on the rods
    if (k > 1.5 && k < 2.5) p.y += sin(uTime * 0.8 + aRand.x * 40.0) * 0.015 * max(p.y, 0.0);

    // colour: deep blue face, orange pads, rods blue above / ember below (light through fog)
    vec3 c = DEEP;
    if (k > 0.5 && k < 1.5) c = mix(SIGNAL, EMBER, aRand.z * 0.6);
    if (k > 1.5) {
      float h = clamp(p.y / 2.4, 0.0, 1.0);
      c = p.y < 0.0 ? mix(SIGNAL, EMBER, aRand.z) : mix(ULTRA, VIOLET, h * aRand.z);
      if (aRand.w > 0.93) c = SIGNAL;             // stray sparks, like the reference
    }

    // explode with scroll: every point leaves along its own direction
    float e = smoothstep(0.0, 1.0, uScroll);
    vec3 dir = normalize(aRand.yzw - 0.5 + vec3(0.0, 0.25, 0.0));
    p += dir * e * e * (2.5 + aRand.x * 9.0);
    p.y += e * aRand.y * 2.0;

    // build-in: a ragged front rises from the fog to the top of the rods; each point lifts into place
    float rank = clamp((position.y + 1.6) / 4.8, 0.0, 1.0) * 0.85 + aRand.x * 0.15;
    float grow = clamp((uBuild * 1.2 - rank) / 0.2, 0.0, 1.0);
    if (k > 2.5) grow = uBuild;
    p.y -= (1.0 - grow) * 0.35;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = k < 0.5 ? 1.6 : k < 1.5 ? 2.2 : k < 2.5 ? 1.7 : 1.4;
    gl_PointSize = size * uPR * (9.0 / -mv.z) * (1.0 + aRand.x * 0.6);

    // fade into the fog below, thin out at the top of the rods
    float a = smoothstep(-1.6, 0.05, p.y);
    a *= 1.0 - smoothstep(1.2, 3.4, p.y) * 0.85;
    if (k > 2.5) a *= 0.55;
    a *= 1.0 - e * 0.55;
    vAlpha = a * grow * (0.55 + aRand.z * 0.45);
    vColor = c;
  }
`

const frag = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.15, d));
  }
`

function Points({ progress }: { progress: RefObject<number> }) {
  const geo = useMemo(build, [])
  const group = useRef<THREE.Group>(null)
  const { gl } = useThree()
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uScroll: { value: 0 }, uPR: { value: gl.getPixelRatio() }, uBuild: { value: 0 } },
  }), [gl])

  // rise from the fog on load, and again each time the finale loops back here
  useEffect(() => {
    const build = () => gsap.fromTo(mat.uniforms.uBuild, { value: reducedMotion ? 1 : 0 }, { value: 1, duration: 2.8, ease: 'power2.out', delay: 0.15 })
    const tw = build()
    window.addEventListener(LOOP_EVENT, build)
    return () => { tw.kill(); window.removeEventListener(LOOP_EVENT, build) }
  }, [mat])

  useFrame((state, dt) => {
    mat.uniforms.uTime.value += dt
    const s = mat.uniforms.uScroll
    s.value += (progress.current - s.value) * Math.min(1, dt * 4)
    const g = group.current
    if (!g) return
    // slow turn, tilt toward the cursor, spin out as it explodes
    const tx = state.pointer.y * 0.08, ty = state.pointer.x * 0.25 + s.value * 1.2
    g.rotation.x += (tx - g.rotation.x) * 0.04
    g.rotation.y += (ty + Math.sin(state.clock.elapsedTime * 0.12) * 0.12 - g.rotation.y) * 0.04
  })

  return (
    <group ref={group} position={[0.4, -0.35, 0]}>
      <points geometry={geo} material={mat} />
    </group>
  )
}

export function Monument({ progress }: { progress: RefObject<number> }) {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [6.2, 4.4, 7.2], fov: 30, near: 0.1, far: 100 }}
      gl={{ antialias: true, alpha: true }}
      onCreated={({ camera }) => camera.lookAt(0, 0.35, 0)}
    >
      <Points progress={progress} />
    </Canvas>
  )
}

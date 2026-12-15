// One scene, one story: the Dabao board tells what is new, then comes apart.
// `s` (0..1) is how far through the dark part of the Straight-talk chapter the scroll is.
//
//   WHAT'S NEW, told on the whole board, around the chip
//   s 0.00–0.13  born in the chip: random bits rise out of the chip and lock into a 128-bit key
//   s 0.13–0.23  the vault: walls grow up out of the board around the key; probes from USB bounce off
//   s 0.23–0.33  the keystore: the key is packed and wrapped; only the wrapped copy sinks into the chip
//   s 0.33–0.42  AES on the CPU: a 4×4 state runs the ten rounds over the key
//   s 0.41–0.47  the story clears; the camera pulls back to the whole board
//
//   OPEN IT UP (P runs 0..1 over s 0.46–1)
//   P 0.00–0.12  the board, whole
//   P 0.12–0.32  the parts lift off, each named
//   P 0.32–0.50  the board splits into its six sheets
//   P 0.50–0.72  the chip climbs out, the rest fades; its coat lifts, the die flips face up
//   P 0.72–1.00  the blocks of the die stand up, each named
import {
  AdditiveBlending, AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, EdgesGeometry,
  Float32BufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  PlaneGeometry, Quaternion, Raycaster, RingGeometry, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { buildDabao, BLOCKS, CHIP } from './dabao'
import { createStage, span } from './stage'

/** Where the story turns from what's new to opening the board, and where opening starts. */
export const NEW_END = 0.42
const OPEN_AT = 0.46
/** The four new things start at these values of s. */
export const NEW_BEATS = [0, 0.13, 0.23, 0.33] as const
/** P (the opening's own progress) for a given s. */
export const openOf = (s: number) => Math.max(0, (s - OPEN_AT) / (1 - OPEN_AT))

export type StoryUI = {
  labels: HTMLElement // holds one absolutely placed label per tracked part
  tip: HTMLElement // the hover card
  hud: HTMLElement // the live readout while the new things play
}

const ACID = new Color('#a6ff4d'), LIME = new Color('#dcff3a'), EMBER = new Color('#ff7a2a'), MAGENTA = new Color('#d22fb0'), VIOLET = new Color('#4e2bd0')
const THERMAL = [ACID, LIME, EMBER, MAGENTA, VIOLET]
const OFF = new Color('#2c3326'), PAPER = new Color('#f2f1ee')
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const bump = (x: number, a: number, b: number) => span(x, a, a + (b - a) * 0.3) * (1 - span(x, b - (b - a) * 0.3, b))

/** A word on a sprite, `h` mm tall. */
function tag(text: string, color: string, h = 1.1) {
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  const f = 30
  g.font = `700 ${f}px "Space Mono", monospace`
  const w = Math.ceil(g.measureText(text).width) + 30
  c.width = w; c.height = f + 24
  g.fillStyle = 'rgba(11,11,12,0.86)'; g.fillRect(0, 0, w, c.height)
  g.strokeStyle = color; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, c.height - 2)
  g.font = `700 ${f}px "Space Mono", monospace`; g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 15, c.height / 2 + 1)
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace
  const s = new Sprite(new SpriteMaterial({ map: t, depthTest: false, transparent: true, opacity: 0 }))
  s.scale.set((h * w) / c.height, h, 1)
  s.renderOrder = 10
  return s
}

/** A soft round glow, for under the chip. */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

/** Wait for a quiet moment, so each step of building the scene lands in its own frame. */
const idle = () => new Promise<void>(r => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => r(), { timeout: 150 })
  else setTimeout(r, 16)
})
const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()))

/**
 * Build the scene a step at a time (each in its own idle moment, so scrolling never stalls), compile
 * its shaders, upload its textures one per frame, and draw it once off screen. `dispose` may be
 * called at any point, even half-way.
 */
export function mountChipStory(host: HTMLElement, progress: { current: number }, ui: StoryUI, still: boolean) {
  let cancelled = false
  let stop: (() => void) | null = null
  const ready = build(host, progress, ui, still, () => cancelled).then(d => { if (cancelled) d(); else stop = d })
  return { ready, dispose: () => { cancelled = true; stop?.(); stop = null } }
}

async function build(host: HTMLElement, progress: { current: number }, ui: StoryUI, still: boolean, cancelled: () => boolean): Promise<() => void> {
  const STILL = 0.93
  let s = still ? STILL : 0
  let time = 0
  let rerollAt = -9
  const bits = new Uint8Array(16)
  crypto.getRandomValues(bits)
  const bit = (i: number) => (bits[i >> 3] >> (7 - (i & 7))) & 1

  await idle()
  const model = buildDabao()
  const { root, parts, layers, layerInfo, chip, restMats } = model
  // transparent from the start (and compiled so): switching it later would recompile every shader mid-scroll
  restMats.forEach(m => { m.transparent = true })
  await idle()
  const stage = createStage(host, frame, { fov: 30, onClick: () => { if (s < NEW_BEATS[1]) { rerollAt = time; crypto.getRandomValues(bits) } } })
  const { scene, camera } = stage
  await idle()
  stage.light()
  scene.add(root)
  scene.add(new AmbientLight('#ffffff', 0.35))
  const key = new DirectionalLight('#ffffff', 2.2); key.position.set(30, 60, 20)
  const rim = new DirectionalLight('#a6ff4d', 0.6); rim.position.set(-40, 20, -40)
  scene.add(key, rim)

  await idle()
  // ================================================================ the new things
  const story = new Object3D()
  story.position.set(0, 0, CHIP.z) // centred on the chip
  scene.add(story)

  // a glow on the board under the chip
  const glow = new Mesh(new PlaneGeometry(16, 16), new MeshBasicMaterial({ map: glowTexture(), color: ACID, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false }))
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.9
  story.add(glow)

  // the 128 bits
  const N = 128
  const bitMesh = new InstancedMesh(new BoxGeometry(0.34, 0.34, 0.34), new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), N)
  bitMesh.frustumCulled = false
  story.add(bitMesh)
  const seeds = Array.from({ length: N }, () => ({ a: Math.random() * Math.PI * 2, r: 2.4 + Math.random() * 5.5, y: 2.5 + Math.random() * 8, sp: 0.4 + Math.random() * 1.2, d: Math.random() }))
  const grid = (i: number, v: Vector3) => v.set(((i % 16) - 7.5) * 0.5, 7, (Math.floor(i / 16) - 3.5) * 0.5)
  const packed = (i: number, v: Vector3) => v.set(((i % 8) - 3.5) * 0.42, 6.6 + (Math.floor(i / 32) - 1.5) * 0.42, ((Math.floor(i / 8) % 4) - 1.5) * 0.42)
  const tagTrng = tag('TRNG → 128-BIT KEY', '#a6ff4d'); tagTrng.position.set(0, 10.2, 0); story.add(tagTrng)

  // the vault: a box that grows up out of the board around the key
  const VW = 5.6, VD = 3.8, VH = 10
  const vaultGeo = new BoxGeometry(VW * 2, VH, VD * 2); vaultGeo.translate(0, VH / 2, 0)
  const vault = new Mesh(vaultGeo, new MeshBasicMaterial({ color: ACID, transparent: true, opacity: 0.06, side: DoubleSide, depthWrite: false }))
  const vaultEdges = new LineSegments(new EdgesGeometry(vaultGeo), new LineBasicMaterial({ color: ACID, transparent: true, opacity: 0.9 }))
  vault.position.y = vaultEdges.position.y = 0.8
  story.add(vault, vaultEdges)
  const tagVault = tag('VAULT · OWN PROCESS', '#a6ff4d'); tagVault.position.set(0, 0.8 + VH + 1, 0); story.add(tagVault)
  // probes from the outside world, in over USB, bouncing off the wall
  const USB_Z = -17.45 - CHIP.z
  const probeMat = new MeshBasicMaterial({ color: '#ff7ad9', toneMapped: false })
  const probeGeo = new SphereGeometry(0.32, 14, 10)
  const probes = Array.from({ length: 6 }, (_, i) => { const m = new Mesh(probeGeo, probeMat); story.add(m); return { m, off: i / 6, lane: (i - 2.5) * 1.6 } })
  const hit = new Mesh(new RingGeometry(0.3, 1.0, 32), new MeshBasicMaterial({ color: '#e3262b', transparent: true, opacity: 0, side: DoubleSide, toneMapped: false, depthWrite: false }))
  story.add(hit)
  const tagShell = tag('SHELL · OUTSIDE WORLD', '#ff7ad9'); tagShell.position.set(0, 5.5, USB_Z + 2); story.add(tagShell)

  // the keystore: three shells close over the packed key; the sealed copy sinks into the chip
  const wraps = [0, 1, 2].map(i => {
    const k = 1 + i * 0.4
    const ls = new LineSegments(new EdgesGeometry(new BoxGeometry(3.8 * k, 2.0 * k, 2.0 * k)), new LineBasicMaterial({ color: i === 2 ? VIOLET : MAGENTA, transparent: true, opacity: 0 }))
    ls.position.y = 6.6
    story.add(ls)
    return ls
  })
  const sealedMat = new MeshStandardMaterial({ color: VIOLET, emissive: VIOLET, emissiveIntensity: 0.6, transparent: true, opacity: 0, roughness: 0.3 })
  const sealed = new Mesh(new RoundedBoxGeometry(3.8, 2.0, 2.0, 3, 0.3), sealedMat)
  story.add(sealed)
  const tagWrap = tag('WRAPPED → RERAM, IN THE CHIP', '#8f7bff'); story.add(tagWrap)

  // AES: a 4×4 state over the vault, fed by the key
  const stateMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.1 })
  const state = new InstancedMesh(new RoundedBoxGeometry(1.0, 1.0, 1.0, 2, 0.12), stateMat, 16)
  state.frustumCulled = false
  story.add(state)
  const stateCol = Array.from({ length: 16 }, () => THERMAL[(Math.random() * 5) | 0].clone())
  const feedGeo = new BufferGeometry(); feedGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(16 * 6), 3))
  const feed = new LineSegments(feedGeo, new LineBasicMaterial({ color: ACID, transparent: true, opacity: 0, blending: AdditiveBlending }))
  feed.frustumCulled = false
  story.add(feed)
  const tagAes = tag('AES-128 · ON THE CPU', '#ff7a2a'); tagAes.position.set(0, 18.8, 0); story.add(tagAes)

  await idle()
  // ================================================================ labels for the opening
  type Tracked = { el: HTMLElement; obj: Object3D; offset: Vector3; group: 'part' | 'layer' | 'block' | 'chip'; on: boolean }
  const tracked: Tracked[] = []
  const mk = (text: string, cls: string) => {
    const el = document.createElement('div')
    el.className = `si-label ${cls}`
    el.innerHTML = `<i></i><span>${text}</span>`
    ui.labels.appendChild(el)
    return el
  }
  for (const part of parts) if (part.label) tracked.push({ el: mk(part.name, ''), obj: part.obj, offset: new Vector3(0, 3, 0), group: 'part', on: false })
  tracked.push({ el: mk('Baochip-1x', 'is-acid'), obj: chip.g, offset: new Vector3(0, 1.2, 0), group: 'chip', on: false })
  for (const [k, o] of Object.entries(layers)) tracked.push({ el: mk(layerInfo[k as keyof typeof layers].name, ''), obj: o, offset: new Vector3(-10.5, 0, 14), group: 'layer', on: false })
  chip.blockMeshes.forEach((m, i) => {
    const b = BLOCKS[i]
    if (b.name) tracked.push({ el: mk(b.name, b.open ? 'is-open' : 'is-closed'), obj: m, offset: new Vector3(0, b.h + 0.15, 0), group: 'block', on: false })
  })

  // what can be hovered: every mesh that names itself
  const pickable: Object3D[] = []
  root.traverse(o => { if ((o as Mesh).isMesh && o.userData.tip) pickable.push(o) })
  const pickChip: Object3D[] = []
  chip.g.traverse(o => { if ((o as Mesh).isMesh && o.userData.tip) pickChip.push(o) })

  // ================================================================ per-frame
  const dummy = new Object3D()
  const v = new Vector3(), w = new Vector3(), target = new Vector3(), chipTarget = new Vector3()
  const quat = new Quaternion(), up = new Vector3(0, 1, 0)
  const col = new Color()
  const ray = new Raycaster(), ptr = new Vector2()
  let hudText = '', lastRound = -1, lastFade = -1, lastTip = '', hoverTick = 0
  let lastS = -1

  function frame(dt: number) {
    // hidden behind the paper still: nothing to draw
    if (!still && progress.current < 0) return false
    time += dt
    const want = still ? STILL : progress.current
    s += (want - s) * Math.min(1, dt * 5)
    if (Math.abs(want - s) < 1e-5) s = want
    const moving = s !== lastS
    lastS = s
    const P = openOf(s)
    const storyOn = s < OPEN_AT + 0.01

    // ---------------------------------------------------------- the opening
    const e1 = span(P, 0.12, 0.3), e2 = span(P, 0.32, 0.48), e3 = span(P, 0.5, 0.62), e3b = span(P, 0.6, 0.72), e4 = span(P, 0.72, 0.9)
    if (moving) {
      for (const part of parts) {
        const own = span(P, 0.12 + (part.lift % 5) * 0.012, 0.3)
        part.obj.position.y = part.base.y + part.lift * own + 16 * e2
      }
      for (const [k, o] of Object.entries(layers)) o.position.y = (o.userData.base as number) + layerInfo[k as keyof typeof layers].spread * e2
      chip.g.position.y = 21 * e1 + 16 * e2 + 8 * e3
      chip.g.rotation.y = CHIP.rot * (1 - e3)
      chip.coatG.position.y = 0.64 + 3.2 * e3b + 4 * e4
      chip.coatG.rotation.z = 0.25 * e3b
      chip.coatG.visible = e4 < 0.6
      chip.ballsG.position.y = 0.12 - 1.6 * e3b
      chip.ballsG.visible = e4 < 0.98
      chip.dieG.position.y = 0.42 + 0.6 * e3b
      chip.dieG.rotation.x = Math.PI * e3b
      chip.blocks.scale.y = Math.max(0.001, e4)
      // the rest of the board fades back while the chip is opened (transparent only while it must be)
      const fade = 1 - span(P, 0.5, 0.58)
      if (fade !== lastFade) { lastFade = fade; restMats.forEach(m => { (m as MeshStandardMaterial).opacity = fade; m.depthWrite = fade > 0.6 }) }
      root.children.forEach(o => { if (o !== chip.g) o.visible = fade > 0.01 })
    }

    // ---------------------------------------------------------- the new things
    story.visible = storyOn
    if (storyOn) storyFrame()

    // ---------------------------------------------------------- camera: the story's view blends into the opening's
    const n = span(s, 0.41, 0.48)
    const close = span(P, 0.5, 0.64)
    const narrow = stage.size.w < 700
    const yawStory = -0.35 + Math.sin(time * 0.12) * 0.08
    const yawOpen = -0.55 + P * 1.1
    const yaw = lerp(yawStory, yawOpen, n) + stage.drag.yaw
    const elevOpen = lerp(lerp(lerp(1.0, 0.78, e1), 0.3, e2), 0.95, close)
    const elev = clamp(lerp(0.72, elevOpen, n) + stage.drag.pitch, 0.12, 1.45)
    const distOpen = lerp(lerp(lerp(lerp(82, 95, e1), 112, e2), 24, close), 15, e4)
    const dist = lerp(44 + span(s, NEW_BEATS[3], NEW_BEATS[3] + 0.03) * 8, distOpen, n) * (narrow ? 1.75 : 1)
    target.set(0, lerp(0, 7, e1), 0).lerp(w.set(0, 2, 0), e2)
    chipTarget.set(0, chip.g.position.y + 0.8, CHIP.z)
    target.lerp(chipTarget, close)
    target.lerp(w.set(0, 6.5 + span(s, NEW_BEATS[3], NEW_BEATS[3] + 0.03) * 4, CHIP.z), 1 - n)
    camera.position.set(target.x + Math.cos(elev) * Math.sin(yaw) * dist, target.y + Math.sin(elev) * dist, target.z + Math.cos(elev) * Math.cos(yaw) * dist)
    camera.lookAt(target)
    // the words take the left of a wide screen, the bottom of a phone's
    camera.setViewOffset(stage.size.w, stage.size.h, stage.size.w > 1000 ? -stage.size.w * 0.16 : 0, stage.size.w < 768 ? stage.size.h * 0.2 : 0, stage.size.w, stage.size.h)
    root.rotation.y = stage.pointer.inside ? stage.pointer.x * 0.04 : 0
    camera.updateMatrixWorld()

    placeLabels(e1, e2, e3, e4)
    // hover: at once when the pointer moves; while only the scroll moves things under it, a few times a second
    if (stage.pointer.moved || (moving && stage.pointer.inside && ++hoverTick % 6 === 0)) hover(P)
    // the story is alive every frame; the opening only when the scroll moves
    return storyOn || moving
  }

  function storyFrame() {
    const b1 = span(s, 0.03, 0.1) // bits lock
    const b2 = span(s, 0.14, 0.2) // vault grows
    const b3 = span(s, 0.24, 0.29) // packed and wrapped
    const b3s = span(s, 0.29, 0.325) // sealed copy into the chip
    const b4 = span(s, 0.34, 0.37) // AES state up
    const out = 1 - span(s, 0.41, 0.46)
    const beat = s < NEW_BEATS[1] ? 0 : s < NEW_BEATS[2] ? 1 : s < NEW_BEATS[3] ? 2 : 3
    const reroll = bump(time - rerollAt, 0, 1.6)
    const intro = span(s, 0, 0.025)

    // the glow under the chip, in the beat's colour
    const gm = glow.material as MeshBasicMaterial
    gm.color.copy(beat === 0 ? ACID : beat === 1 ? LIME : beat === 2 ? VIOLET : EMBER)
    gm.opacity = (0.55 + 0.25 * Math.sin(time * 3)) * intro * out + (beat === 2 ? span(b3s, 0.7, 1) * 0.5 : 0) * out
    ;(tagTrng.material as SpriteMaterial).opacity = intro * (1 - b2) * out * (beat === 0 ? 1 : 0)

    // bits: out of the chip, swarming, then locked; later packed
    for (let i = 0; i < N; i++) {
      const sd = seeds[i]
      const born = span(s, sd.d * 0.02, 0.025 + sd.d * 0.02)
      const ang = sd.a + time * sd.sp * 0.7
      v.set(Math.cos(ang) * sd.r * born, lerp(0.8, sd.y, born) + Math.sin(time * sd.sp + i) * 0.4, Math.sin(ang) * sd.r * born * 0.7)
      const lock = clamp(b1 - reroll)
      grid(i, w)
      if (b3 > 0) { packed(i, dummy.position); w.lerp(dummy.position, b3) }
      v.lerp(w, lock)
      const on = bit(i)
      if (lock < 0.98) col.copy(THERMAL[(i + Math.floor(time * 12 + sd.a * 9)) % 5]).lerp(on ? ACID : OFF, lock)
      else col.copy(on ? ACID : OFF)
      if (b3 > 0.5) col.lerp(MAGENTA, (b3 - 0.5) * 1.4)
      dummy.position.copy(v)
      dummy.rotation.set(time * sd.sp * (1 - lock), time * sd.sp * 0.7 * (1 - lock), 0)
      dummy.scale.setScalar(Math.max(0.001, born * out * (1 - b4 * 0.5) * (on || lock < 0.98 ? 1 : 0.7)))
      dummy.updateMatrix()
      bitMesh.setMatrixAt(i, dummy.matrix)
      bitMesh.setColorAt(i, col)
    }
    bitMesh.instanceMatrix.needsUpdate = true
    if (bitMesh.instanceColor) bitMesh.instanceColor.needsUpdate = true

    // the vault grows up out of the board
    const vy = Math.max(0.001, b2 * out)
    vault.scale.y = vaultEdges.scale.y = vy
    vault.visible = vaultEdges.visible = b2 > 0.001
    ;(vault.material as MeshBasicMaterial).opacity = 0.05 + 0.04 * Math.sin(time * 3)
    ;(vaultEdges.material as LineBasicMaterial).opacity = 0.9 * out
    ;(tagVault.material as SpriteMaterial).opacity = span(b2, 0.8, 1) * (beat === 1 ? 1 : 0.35) * out * (1 - b4)

    // probes: in from USB, off the wall, back
    const probeOn = (beat === 1 ? span(b2, 0.5, 1) : beat === 2 ? 1 - b3 : 0) * out
    let hitA = 0
    for (const pr of probes) {
      const f = (time * 0.5 + pr.off) % 1
      const go = f < 0.5 ? f / 0.5 : 1 - (f - 0.5) / 0.5
      pr.m.position.set(pr.lane, 2.4 + Math.abs(pr.lane) * 0.5, lerp(USB_Z + 3, -VD - 0.4, go))
      pr.m.visible = probeOn > 0.02
      pr.m.scale.setScalar(Math.max(0.001, probeOn))
      if (go > 0.92) { hitA = Math.max(hitA, (go - 0.92) / 0.08); hit.position.set(pr.lane, pr.m.position.y, -VD - 0.05) }
    }
    ;(hit.material as MeshBasicMaterial).opacity = hitA * probeOn
    ;(tagShell.material as SpriteMaterial).opacity = probeOn

    // the keystore wraps; the sealed copy sinks into the chip
    wraps.forEach((ls, i) => {
      const p = span(b3, 0.15 + i * 0.15, 0.5 + i * 0.15)
      ;(ls.material as LineBasicMaterial).opacity = p * (1 - b4) * out
      ls.scale.setScalar(lerp(2.6, 1, p))
      ls.rotation.set((1 - p) * 0.8, (1 - p) * (i % 2 ? -2 : 2) + time * 0.2 * (1 - p), 0)
    })
    sealed.visible = b3 > 0.85 && b3s < 0.999
    sealed.position.set(0, lerp(6.6, 0.75, b3s), 0)
    sealed.scale.set(lerp(1, CHIP.w / 3.8, b3s), lerp(1, 0.1, b3s), lerp(1, CHIP.d / 2.0, b3s))
    sealedMat.opacity = span(b3, 0.85, 1) * 0.9
    tagWrap.position.set(0, sealed.position.y + 2.2, 0)
    ;(tagWrap.material as SpriteMaterial).opacity = span(b3, 0.9, 1) * (beat === 2 ? 1 : 0) * out

    // AES: AddRoundKey, then SubBytes, ShiftRows, MixColumns ×9, a last round without MixColumns
    const R = beat === 3 ? (time * 0.75) % 11.5 : 0
    const round = Math.min(10, Math.floor(R))
    const f = R - Math.floor(R)
    if (round !== lastRound && f < 0.3) { lastRound = round; for (let i = 0; i < 16; i++) stateCol[i].copy(THERMAL[(Math.random() * 5) | 0]) }
    const sub = round > 0 ? span(f, 0, 0.22) : 1
    const shift = round > 0 ? span(f, 0.25, 0.48) : 0
    const mix = round > 0 && round < 10 ? span(f, 0.5, 0.72) : 0
    const add = bump(f, 0.75, 1)
    const fp = feedGeo.attributes.position as Float32BufferAttribute
    const sv = Math.max(0.001, b4 * out)
    state.visible = b4 > 0.001
    for (let i = 0; i < 16; i++) {
      const r = i >> 2, c = i & 3
      const to = ((c - r) % 4 + 4) % 4
      // ShiftRows: row r moves r places left, the ones that wrap go round in front
      const x = r === 0 ? c : to < c ? lerp(c, to, shift) : shift < 0.5 ? lerp(c, -1, shift * 2) : lerp(4, to, (shift - 0.5) * 2)
      dummy.position.set((x - 1.5) * 1.3, 14 + (1.5 - r) * 1.3, r > 0 && to > c ? Math.sin(shift * Math.PI) * 2 : 0)
      dummy.quaternion.copy(quat.setFromAxisAngle(up, mix * Math.PI * 2))
      dummy.scale.setScalar(sv * (1 + add * 0.2))
      dummy.updateMatrix()
      state.setMatrixAt(i, dummy.matrix)
      state.setColorAt(i, col.copy(stateCol[i]).lerp(PAPER, 1 - sub).lerp(ACID, add))
      fp.setXYZ(i * 2, (c - 1.5) * 0.5, 7.4, (r - 1.5) * 0.4)
      fp.setXYZ(i * 2 + 1, dummy.position.x, dummy.position.y, dummy.position.z)
    }
    dummy.quaternion.identity()
    state.instanceMatrix.needsUpdate = true
    if (state.instanceColor) state.instanceColor.needsUpdate = true
    fp.needsUpdate = true
    ;(feed.material as LineBasicMaterial).opacity = add * sv * 0.9
    ;(tagAes.material as SpriteMaterial).opacity = b4 * out

    // the readout
    let t = ''
    if (beat === 0) t = `ENTROPY ${String(Math.round(clamp(b1 - reroll) * 128)).padStart(3, '0')}/128 BITS · CLICK FOR A NEW KEY`
    else if (beat === 1) t = `PROBES FROM OUTSIDE: ${probeOn > 0.05 ? 'REFUSED' : '—'} · KEY SEEN BY SHELL: NO`
    else if (beat === 2) t = `PLAIN KEY IN RERAM: NEVER · WRAPPED COPY ${b3s > 0.95 ? 'STORED' : 'SEALING'}`
    else t = `ROUND ${String(round).padStart(2, '0')}/10 · ${round === 0 ? 'ADD ROUND KEY' : f < 0.25 ? 'SUB BYTES' : f < 0.5 ? 'SHIFT ROWS' : f < 0.75 ? (round < 10 ? 'MIX COLUMNS' : 'NO MIX IN ROUND 10') : 'ADD ROUND KEY'}`
    if (t !== hudText) { hudText = t; ui.hud.textContent = t }
  }

  function placeLabels(e1: number, e2: number, e3: number, e4: number) {
    const show = { part: e1 > 0.75 && e2 < 0.2 && e3 < 0.05, chip: e1 > 0.75 && e3 < 0.05, layer: e2 > 0.8 && e3 < 0.05, block: e4 > 0.85 }
    for (const tr of tracked) {
      const on = show[tr.group]
      if (on !== tr.on) { tr.on = on; tr.el.classList.toggle('is-on', on) }
      if (!on) continue
      if (tr.group === 'block') tr.obj.localToWorld(v.set(0, tr.offset.y, 0))
      else { tr.obj.getWorldPosition(v); v.add(tr.offset) }
      v.project(camera)
      tr.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * stage.size.w).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * stage.size.h).toFixed(1)}px, 0)`
    }
  }

  function hover(P: number) {
    if (!stage.pointer.inside || s < OPEN_AT) { if (lastTip) { ui.tip.classList.remove('is-on'); lastTip = '' } return }
    ptr.set(stage.pointer.x, stage.pointer.y)
    ray.setFromCamera(ptr, camera)
    const hits = ray.intersectObjects(span(P, 0.5, 0.58) > 0.4 ? pickChip : pickable, false)
    const h = hits.find(x => x.object.visible)
    const tip = h ? `${h.object.userData.tip}|${h.object.userData.info}` : ''
    if (tip !== lastTip) {
      lastTip = tip
      if (h) { ui.tip.innerHTML = `<b>${h.object.userData.tip}</b><span>${h.object.userData.info}</span>`; ui.tip.classList.add('is-on') }
      else ui.tip.classList.remove('is-on')
    }
    if (h) {
      const x = (stage.pointer.x * 0.5 + 0.5) * stage.size.w, y = (-stage.pointer.y * 0.5 + 0.5) * stage.size.h
      ui.tip.style.transform = `translate3d(${Math.min(x + 18, stage.size.w - 280).toFixed(0)}px, ${(y + 18).toFixed(0)}px, 0)`
    }
  }

  // compile every shader with every piece showing, then upload the textures a frame at a time
  story.visible = true
  bitMesh.setColorAt(0, col.set('#fff')); state.setColorAt(0, col)
  await idle()
  if (cancelled()) { stage.dispose(); return () => {} }
  await stage.warm()
  const textures = new Set<import('three').Texture>()
  scene.traverse(o => {
    const mats = ([] as unknown[]).concat((o as Mesh).material ?? [])
    mats.forEach(m => { const t = (m as { map?: import('three').Texture | null }).map; if (t) textures.add(t) })
  })
  for (const t of textures) { if (cancelled()) break; stage.renderer.initTexture(t); await nextFrame() }
  if (cancelled()) { stage.dispose(); return () => {} }
  // one draw while still hidden, with everything in view: every shape's buffers reach the GPU now,
  // not on the frame the scene is revealed
  await idle()
  if (cancelled()) { stage.dispose(); return () => {} }
  camera.position.set(0, 160, 60); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  stage.renderer.render(scene, camera)
  stage.start()
  lastS = -1

  return () => { stage.dispose(); ui.labels.innerHTML = '' }
}

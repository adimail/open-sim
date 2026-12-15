// The Dabao board in 3D, built part by part from a photo of the real board (v3).
// Units are millimetres. x runs across the board (-10.5 left .. +10.5 right, seen from the top with
// the USB-C end away from you), z runs along it (-20.5 at the USB end .. +20.5 at RESET), y is up,
// and the top of the board is y = 0. Sizes follow the datasheets of the usual parts (USB-C receptacle,
// 6 mm tactile switch, 3225 crystal, SOT-23-6, 0402/0805/1206 passives); positions follow the photo.
// The chip is a chip-scale package: the bare die with 71 solder balls, turned 45° on the board.
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, Material, Matrix4,
  Mesh, MeshStandardMaterial, Object3D, Path, PlaneGeometry, Shape, SphereGeometry, SRGBColorSpace, Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export const BOARD = { w: 21, l: 41, t: 1.6 }
const PX = 32 // texture pixels per mm
const pinZ = (k: number) => -19.05 + 2.54 * k
const PIN_X = 8.89
export const LEFT_PINS = ['PC13', 'PC12', 'GND', 'PC11', 'PC10', 'PC9', 'PC8', 'GND', 'PC7', 'PC3', 'PC2', 'PC1', 'GND', 'PC0', 'PB14', 'PB13']
export const RIGHT_PINS = ['VBUS', 'VSYS', 'GND', 'ON', '3.3V', 'PB5', 'PB4', 'GND', 'PB3', 'PB2', 'RUN', 'PB1', 'GND', 'PB11', 'PB12', 'GND']
const HOLES: [number, number][] = [[-5.7, -18.7], [5.7, -18.7], [-5.7, 18.7], [5.7, 18.7]]
export const CHIP = { x: 0, z: -1.5, w: 4.2, d: 4.0, rot: Math.PI / 4 }

// ---------------------------------------------------------------- textures

const cx = (x: number) => (x + BOARD.w / 2) * PX
const cy = (z: number) => (z + BOARD.l / 2) * PX

function canvas(w = BOARD.w * PX, h = BOARD.l * PX) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return { c, g: c.getContext('2d')! }
}
function tex(c: HTMLCanvasElement) {
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** The board's outline: rounded corners, half-hole notches on both long edges, four mounting holes. */
function outline(g: CanvasRenderingContext2D) {
  g.beginPath()
  g.roundRect(0, 0, BOARD.w * PX, BOARD.l * PX, 0.7 * PX)
  g.fill()
  g.globalCompositeOperation = 'destination-out'
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) {
    g.beginPath(); g.arc(cx(s * BOARD.w / 2), cy(pinZ(k)), 0.55 * PX, 0, Math.PI * 2); g.fill()
    g.beginPath(); g.arc(cx(s * PIN_X), cy(pinZ(k)), 0.5 * PX, 0, Math.PI * 2); g.fill()
  }
  for (const [x, z] of HOLES) { g.beginPath(); g.arc(cx(x), cy(z), 1.05 * PX, 0, Math.PI * 2); g.fill() }
  g.globalCompositeOperation = 'source-over'
}

/** Copper routes, roughly as the photo shows them: pins in towards the chip, USB pair, power. */
function routes(): [number, number][][] {
  const out: [number, number][][] = []
  const zc = CHIP.z
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) {
    const name = (s < 0 ? LEFT_PINS : RIGHT_PINS)[k]
    if (name === 'GND') continue
    const z = pinZ(k)
    const x1 = s * (6.4 - (k % 3) * 0.35)
    const dz = Math.sign(zc - z) * Math.min(Math.abs(zc - z), Math.abs(x1) - 2.9)
    const x2 = x1 - s * Math.abs(dz)
    out.push([[s * 7.6, z], [x1, z], [x2, z + dz], [s * 2.3, zc + (z - zc) * 0.12 + dz * 0.05]])
  }
  out.push([[-0.35, -13.6], [-0.35, -6], [-0.6, -4.2]], [[0.35, -13.6], [0.35, -6], [0.6, -4.2]])
  out.push([[3.9, -9.2], [3.9, -5.6], [1.8, -3.5]], [[-3.75, 4.5], [-1.9, 2.6], [-1.2, 0.8]])
  out.push([[-4.4, -2.5], [-2.6, -2.5], [-1.8, -1.7]], [[-4.4, -2.5], [-4.4, -0.6], [-2.4, 0.2]])
  out.push([[0.3, 16.9], [0.3, 13], [2.6, 10.7], [2.6, 3], [1.1, 1.2]])
  out.push([[-3.8, -10.1], [-1.6, -7.9], [-0.9, -4.6]])
  return out
}

function copperTexture(bottom: boolean) {
  const { c, g } = canvas()
  g.fillStyle = '#000'
  if (bottom) {
    // the bottom is mostly a ground pour, with a few routes cut out of it
    g.fillStyle = '#b87333'
    outline(g)
    g.strokeStyle = 'rgba(0,0,0,1)'; g.lineWidth = 0.5 * PX; g.globalCompositeOperation = 'destination-out'
    for (const r of routes().slice(0, 14)) {
      g.beginPath(); r.forEach(([x, z], i) => (i ? g.lineTo(cx(-x), cy(z)) : g.moveTo(cx(-x), cy(z)))); g.stroke()
    }
    g.globalCompositeOperation = 'source-over'
  } else {
    g.strokeStyle = '#c47a3c'; g.lineWidth = 0.22 * PX; g.lineJoin = 'round'; g.lineCap = 'round'
    for (const r of routes()) { g.beginPath(); r.forEach(([x, z], i) => (i ? g.lineTo(cx(x), cy(z)) : g.moveTo(cx(x), cy(z)))); g.stroke() }
    // the chip's landing pads: 71 of them, under where the balls sit
    g.save(); g.translate(cx(CHIP.x), cy(CHIP.z)); g.rotate(CHIP.rot); g.fillStyle = '#d4a24a'
    for (const [x, z] of balls()) { g.beginPath(); g.arc(x * PX, z * PX, 0.13 * PX, 0, Math.PI * 2); g.fill() }
    g.restore()
  }
  // pads (both sides): gold finish
  g.fillStyle = '#e0ac48'
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) {
    const z = pinZ(k)
    g.fillRect(cx(s < 0 ? -10.5 : 7.6), cy(z - 0.85), 2.9 * PX, 1.7 * PX)
  }
  for (const [x, z] of HOLES) { g.beginPath(); g.arc(cx(x), cy(z), 1.55 * PX, 0, Math.PI * 2); g.fill() }
  // outline cut
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#000'; outline(g); g.globalCompositeOperation = 'source-over'
  return tex(c)
}

function maskTexture(bottom: boolean) {
  const { c, g } = canvas()
  g.fillStyle = '#0f8a26'
  outline(g)
  if (!bottom) {
    // copper under the mask shows as a lighter green line
    g.strokeStyle = '#23a63a'; g.lineWidth = 0.24 * PX; g.lineJoin = 'round'; g.lineCap = 'round'
    for (const r of routes()) { g.beginPath(); r.forEach(([x, z], i) => (i ? g.lineTo(cx(x), cy(z)) : g.moveTo(cx(x), cy(z)))); g.stroke() }
  }
  // openings over the pads, the holes' rings and the chip's landing
  g.globalCompositeOperation = 'destination-out'
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) g.fillRect(cx(s < 0 ? -10.6 : 7.5), cy(pinZ(k) - 0.95), 3.1 * PX, 1.9 * PX)
  for (const [x, z] of HOLES) { g.beginPath(); g.arc(cx(x), cy(z), 1.65 * PX, 0, Math.PI * 2); g.fill() }
  if (!bottom) { g.save(); g.translate(cx(CHIP.x), cy(CHIP.z)); g.rotate(CHIP.rot); g.fillRect(-2.2 * PX, -2.1 * PX, 4.4 * PX, 4.2 * PX); g.restore() }
  g.globalCompositeOperation = 'source-over'
  return tex(c)
}

function silkTexture() {
  const { c, g } = canvas()
  g.fillStyle = '#f4f4ef'; g.strokeStyle = '#f4f4ef'
  const font = (mm: number, w = 700) => `${w} ${mm * PX}px "Archivo Variable", "Helvetica Neue", Arial, sans-serif`
  g.textBaseline = 'middle'
  // pin names, as on the board: sideways where a part leaves no room
  const label = (t: string, x: number, z: number, align: CanvasTextAlign, vertical: boolean) => {
    g.save(); g.translate(cx(x), cy(z))
    if (vertical) { g.rotate(-Math.PI / 2); g.textAlign = 'center' } else g.textAlign = align
    g.font = font(1.0); g.fillText(t, 0, 0); g.restore()
  }
  LEFT_PINS.forEach((t, k) => label(t, k >= 2 && k <= 7 ? -6.9 : -7.25, pinZ(k), 'left', k >= 2 && k <= 7))
  RIGHT_PINS.forEach((t, k) => label(t, k >= 2 && k <= 6 ? 6.9 : 7.25, pinZ(k) + (k < 2 ? 0.6 : 0), 'right', k >= 2 && k <= 6))
  // reference designators
  const ref = (t: string, x: number, z: number, rot = 0) => {
    g.save(); g.translate(cx(x), cy(z)); g.rotate(rot); g.textAlign = 'center'; g.font = font(0.8, 600); g.fillText(t, 0, 0); g.restore()
  }
  ref('PROG', -3.4, -6.4); ref('R11', -2.1, -13.9); ref('U5', 0.6, -7.9); ref('R5', 1.9, -12.9); ref('R6', 1.5, -11.2)
  ref('R7', 2.2, -10.4); ref('R10', 6.0, -13.4); ref('R1', 6.0, -15.0); ref('L1', 4.3, -7.2, -Math.PI / 2)
  ref('C12', 6.2, -8.3, -Math.PI / 2); ref('C18', 1.7, -7.2, -Math.PI / 3); ref('C5', -1.3, -5.6); ref('C1', -4.3, -4.7)
  ref('Y2', -2.7, -4.6); ref('R3', -6.3, -2.4, -Math.PI / 2); ref('C10', -2.6, 1.3); ref('C4', -1.1, 1.4); ref('C7', 0.1, 1.9)
  ref('C11', 0.9, 2.5); ref('C8', 1.8, 2.9); ref('R2', 3.4, 2.6, -Math.PI / 2); ref('C13', 2.6, 1.6, -Math.PI / 2)
  ref('U1', 3.6, -1.9, -Math.PI / 2); ref('C14', 3.9, -4.9); ref('C15', 2.6, -4.7, -Math.PI / 3); ref('R4', 5.4, 4.0, -Math.PI / 2)
  ref('L2', 1.6, 5.8, -Math.PI / 2); ref('C17', -6.4, 3.6, -Math.PI / 2); ref('R8', -4.9, 7.0); ref('R9', -4.9, 8.5); ref('C16', -2.4, 8.7)
  ref('RESET', -4.1, 16.9, -Math.PI / 2)
  // the logo: "ba", then a square and an "o", then the name
  g.textAlign = 'center'
  g.font = font(2.9, 800); g.fillText('ba', cx(0.5), cy(10.6))
  g.fillRect(cx(-0.6), cy(12.1), 1.4 * PX, 1.4 * PX)
  g.lineWidth = 0.5 * PX; g.beginPath(); g.arc(cx(1.7), cy(12.8), 0.75 * PX, 0, Math.PI * 2); g.stroke()
  g.font = font(1.15, 800); g.fillText('baochip', cx(0.6), cy(14.4))
  // little marks: pin 1 and the outlines of the buttons
  g.lineWidth = 0.15 * PX
  g.beginPath(); g.moveTo(cx(-9.4), cy(-20.1)); g.lineTo(cx(-7.9), cy(-18.6)); g.stroke()
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#000'; outline(g); g.globalCompositeOperation = 'source-over'
  return tex(c)
}

/** Small print on a part's top, white or laser-grey on black. */
function printTexture(lines: string[], w: number, h: number, opts: { bg: string; fg: string; size: number; logo?: boolean }) {
  const s = 96
  const { c, g } = canvas(Math.round(w * s), Math.round(h * s))
  g.fillStyle = opts.bg; g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = opts.fg; g.textAlign = 'center'; g.textBaseline = 'middle'
  const lh = opts.size * s * 1.25
  lines.forEach((t, i) => {
    g.font = `${i === 0 && opts.logo ? 700 : 500} ${opts.size * s * (i === 0 && opts.logo ? 1.15 : 1)}px "Space Mono", monospace`
    g.fillText(t, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * lh)
  })
  if (opts.logo) { g.beginPath(); g.arc(0.35 * s, 0.35 * s, 0.12 * s, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fill() }
  return tex(c)
}

// ---------------------------------------------------------------- the chip's balls

/** The 71 ball positions (mm, chip-local): an 8 × 9 grid, A1 left empty as the corner key. */
export function balls(): [number, number][] {
  const out: [number, number][] = []
  for (let r = 0; r < 8; r++) for (let col = 0; col < 9; col++) {
    if (r === 0 && col === 0) continue
    out.push([(col - 4) * 0.42, (r - 3.5) * 0.42])
  }
  return out
}

// ---------------------------------------------------------------- the die's floorplan

export type Block = { id: string; name: string; x0: number; x1: number; z0: number; z1: number; open: boolean; h: number; color: string; tip: string }

/**
 * An illustrative floorplan of the die (not the real layout, which isn't published as a picture):
 * the blocks the Baochip-1x has, in sensible places and rough proportions. `open` is whether the
 * block's design is public RTL (everything that computes on data) or a closed part (bus, PHY, analog).
 */
export const BLOCKS: Block[] = [
  { id: 'rram', name: 'ReRAM · 4 MiB', x0: -1.85, x1: -0.1, z0: -1.75, z1: -0.3, open: true, h: 0.5, color: '#4e2bd0', tip: 'Non-volatile memory: keeps the firmware and the wrapped key through power-off.' },
  { id: 'sram', name: 'SRAM · 2 MiB', x0: 0.05, x1: 1.85, z0: -1.75, z1: -0.85, open: true, h: 0.38, color: '#6b4fe0', tip: 'Working memory, ECC-protected. Each Xous process gets its own pages of it.' },
  { id: 'crypto', name: 'Crypto engines', x0: 0.05, x1: 1.0, z0: -0.7, z1: 0.15, open: true, h: 0.7, color: '#d22fb0', tip: 'Hardware accelerators for the maths of security. Milenage runs on the CPU\'s AES instructions.' },
  { id: 'trng', name: 'TRNG', x0: 1.15, x1: 1.85, z0: -0.7, z1: -0.3, open: true, h: 0.9, color: '#a6ff4d', tip: 'True random number generator: physical noise in, random bits out. Our key is born here.' },
  { id: 'keys', name: 'Key slots', x0: 1.15, x1: 1.85, z0: -0.15, z1: 1.0, open: true, h: 0.62, color: '#dcff3a', tip: 'Hardware-protected key slots and one-way counters. They wrap our key so ReRAM only ever holds it sealed.' },
  { id: 'cpu', name: 'CPU + MMU', x0: -1.85, x1: -0.65, z0: -0.15, z1: 1.0, open: true, h: 1.05, color: '#ff7a2a', tip: 'VexRiscv RISC-V at 350 MHz with a memory-management unit: walls between processes, so the vault is its own.' },
  { id: 'bio0', name: 'BIO', x0: -0.5, x1: -0.15, z0: 0.3, z1: 1.0, open: true, h: 0.55, color: '#f2f1ee', tip: 'Bao I/O: four small PicoRV32 cores at 700 MHz that drive pins with exact timing. Next: the SIM contacts.' },
  { id: 'bio1', name: '', x0: -0.1, x1: 0.25, z0: 0.3, z1: 1.0, open: true, h: 0.55, color: '#f2f1ee', tip: 'BIO core 2 of 4.' },
  { id: 'bio2', name: '', x0: 0.3, x1: 0.65, z0: 0.3, z1: 1.0, open: true, h: 0.55, color: '#f2f1ee', tip: 'BIO core 3 of 4.' },
  { id: 'bio3', name: '', x0: 0.7, x1: 1.0, z0: 0.3, z1: 1.0, open: true, h: 0.55, color: '#f2f1ee', tip: 'BIO core 4 of 4.' },
  { id: 'usb', name: 'USB PHY', x0: -1.85, x1: -0.4, z0: 1.15, z1: 1.75, open: false, h: 0.3, color: '#8a8a86', tip: 'The USB line driver (closed). Our link to the Raspberry Pi.' },
  { id: 'pll', name: 'PLL · power', x0: -0.25, x1: 0.75, z0: 1.15, z1: 1.75, open: false, h: 0.3, color: '#8a8a86', tip: 'Clock multiplier and voltage regulators (closed, analog).' },
  { id: 'axi', name: 'AXI bus', x0: 0.9, x1: 1.85, z0: 1.15, z1: 1.75, open: false, h: 0.3, color: '#8a8a86', tip: 'The bus that wires the blocks together (closed).' },
]

function floorplanTexture() {
  const s = 220
  const { c, g } = canvas(Math.round(CHIP.w * s), Math.round(CHIP.d * s))
  g.fillStyle = '#2b2c33'; g.fillRect(0, 0, c.width, c.height)
  // the pad ring
  g.fillStyle = '#7d6f4a'
  for (let i = 0; i < 26; i++) {
    const t = (i + 0.5) / 26
    g.fillRect(t * c.width - 4, 6, 8, 16); g.fillRect(t * c.width - 4, c.height - 22, 8, 16)
    g.fillRect(6, t * c.height - 4, 16, 8); g.fillRect(c.width - 22, t * c.height - 4, 16, 8)
  }
  // standard-cell texture: fine rows
  g.globalAlpha = 0.16; g.fillStyle = '#9aa0b8'
  for (let y = 30; y < c.height - 30; y += 3) g.fillRect(30, y, c.width - 60, 1)
  g.globalAlpha = 1
  for (const b of BLOCKS) {
    const x = (b.x0 + CHIP.w / 2) * s, y = (b.z0 + CHIP.d / 2) * s, w = (b.x1 - b.x0) * s, h = (b.z1 - b.z0) * s
    g.fillStyle = b.open ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.03)'; g.fillRect(x, y, w, h)
    g.strokeStyle = 'rgba(220,220,230,0.35)'; g.lineWidth = 2; g.strokeRect(x, y, w, h)
  }
  return tex(c)
}

// ---------------------------------------------------------------- materials

// one shared material per finish: fewer state changes for the GPU. The chip gets its own (see
// chipGroup), so it can stay solid while the rest of the board fades back.
const shared = new Map<string, MeshStandardMaterial>()
const finish = (key: string, make: () => MeshStandardMaterial) => () => {
  let m = shared.get(key)
  if (!m) { m = make(); shared.set(key, m) }
  return m
}
const M = {
  metal: finish('metal', () => new MeshStandardMaterial({ color: '#d6d8dc', metalness: 1, roughness: 0.28 })),
  brass: finish('brass', () => new MeshStandardMaterial({ color: '#c9a24c', metalness: 1, roughness: 0.32 })),
  black: finish('black', () => new MeshStandardMaterial({ color: '#141416', metalness: 0.1, roughness: 0.55 })),
  ceramic: finish('ceramic', () => new MeshStandardMaterial({ color: '#b9a585', metalness: 0, roughness: 0.6 })),
  tin: finish('tin', () => new MeshStandardMaterial({ color: '#c8c9cc', metalness: 0.9, roughness: 0.35 })),
  ferrite: finish('ferrite', () => new MeshStandardMaterial({ color: '#3a3b3e', metalness: 0.2, roughness: 0.5 })),
  plastic: finish('plastic', () => new MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.6 })),
  void: finish('void', () => new MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.9 })),
  tongue: finish('tongue', () => new MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.6 })),
}

// ---------------------------------------------------------------- parts

export type Part = {
  id: string
  name: string
  tip: string
  obj: Object3D
  /** Where it rests, and how far it climbs when the board comes apart. */
  base: Vector3
  lift: number
  /** Shown as a label while the parts float. */
  label: boolean
}

function at(o: Object3D, x: number, y: number, z: number, ry = 0) { o.position.set(x, y, z); o.rotation.y = ry; return o }

function usbC() {
  const g = new Group()
  const shell = new Mesh(new RoundedBoxGeometry(8.94, 3.16, 7.35, 3, 1.2), M.metal())
  shell.position.y = 1.58
  const mouth = new Mesh(new RoundedBoxGeometry(7.6, 2.0, 1.2, 3, 0.9), M.void())
  mouth.position.set(0, 1.58, -3.2)
  const tongue = new Mesh(new BoxGeometry(5.6, 0.6, 1.0), M.tongue())
  tongue.position.set(0, 1.58, -3.3)
  // the slots on top of the shell, and its legs
  for (const x of [-1.2, 1.5]) {
    const s = new Mesh(new BoxGeometry(x < 0 ? 1.0 : 1.4, 0.05, 0.7), M.void())
    s.position.set(x, 3.17, 0.6); g.add(s)
  }
  for (const s of [-1, 1]) { const leg = new Mesh(new BoxGeometry(0.6, 1.2, 1.2), M.metal()); leg.position.set(s * 4.55, 0.4, 1.8); g.add(leg) }
  g.add(shell, mouth, tongue)
  return g
}

function tactSwitch() {
  const g = new Group()
  const base = new Mesh(new RoundedBoxGeometry(5.2, 1.1, 5.2, 2, 0.25), M.plastic())
  base.position.y = 0.55
  const plate = new Mesh(new CylinderGeometry(2.75, 2.75, 0.4, 8), M.metal())
  plate.position.y = 1.3; plate.rotation.y = Math.PI / 8
  const dome = new Mesh(new CylinderGeometry(2.0, 2.2, 0.25, 32), M.metal())
  dome.position.y = 1.6
  const cap = new Mesh(new CylinderGeometry(1.2, 1.2, 0.8, 40), M.brass())
  cap.position.y = 2.0
  g.add(base, plate, dome, cap)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new Mesh(new BoxGeometry(1.1, 0.2, 0.7), M.metal())
    leg.position.set(sx * 3.0, 0.1, sz * 2.1); g.add(leg)
  }
  return g
}

function crystal() {
  const g = new Group()
  const base = new Mesh(new RoundedBoxGeometry(2.5, 0.45, 3.2, 2, 0.12), M.ceramic())
  base.position.y = 0.22
  const lidMat = [M.metal(), M.metal(), new MeshStandardMaterial({ map: printTexture(['YXC', '48.000', '525SAI'], 2.2, 2.9, { bg: '#cfd1d5', fg: '#4a4b50', size: 0.42 }), metalness: 0.85, roughness: 0.35 }), M.metal(), M.metal(), M.metal()]
  const lid = new Mesh(new BoxGeometry(2.2, 0.4, 2.9), lidMat)
  lid.position.y = 0.65
  g.add(base, lid)
  return g
}

function sot(len: number, wid: number, leads: number, mark: string) {
  const g = new Group()
  const top = new MeshStandardMaterial({ map: printTexture([mark], wid, len, { bg: '#151517', fg: '#9a9aa0', size: Math.min(0.55, wid * 0.32) }), roughness: 0.6 })
  const body = new Mesh(new BoxGeometry(wid, 0.9, len), [M.black(), M.black(), top, M.black(), M.black(), M.black()])
  body.position.y = 0.55
  g.add(body)
  const per = Math.ceil(leads / 2)
  for (let i = 0; i < leads; i++) {
    const side = i < per ? -1 : 1
    const j = i < per ? i : i - per
    const n = i < per ? per : leads - per
    const lead = new Mesh(box(0.55, 0.15, 0.4), M.tin())
    lead.position.set(side * (wid / 2 + 0.25), 0.12, (j - (n - 1) / 2) * (len / Math.max(n, 2)) * 1.0)
    g.add(lead)
  }
  return g
}

const geoCache = new Map<string, BoxGeometry>()
const box = (x: number, y: number, z: number) => {
  const k = `${x}|${y}|${z}`
  let g = geoCache.get(k)
  if (!g) { g = new BoxGeometry(x, y, z); geoCache.set(k, g) }
  return g
}

function passive(l: number, w: number, h: number, kind: 'cap' | 'res' | 'ind') {
  const g = new Group()
  const body = kind === 'cap' ? M.ceramic() : kind === 'ind' ? M.ferrite() : M.black()
  const b = new Mesh(box(l * 0.7, h, w), body)
  b.position.y = h / 2
  g.add(b)
  for (const s of [-1, 1]) {
    const e = new Mesh(box(l * 0.16, h * 1.02, w * 1.02), M.tin())
    e.position.set(s * l * 0.42, h / 2, 0); g.add(e)
  }
  return g
}

function chipGroup() {
  const g = new Group()
  const tin = new MeshStandardMaterial({ color: '#c8c9cc', metalness: 0.9, roughness: 0.35 })
  const black = new MeshStandardMaterial({ color: '#141416', metalness: 0.1, roughness: 0.55 })
  // the balls
  const ballGeo = new SphereGeometry(0.13, 12, 8)
  const pts = balls()
  const ballMesh = new InstancedMesh(ballGeo, tin, pts.length)
  const m = new Matrix4()
  pts.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); ballMesh.setMatrixAt(i, m) })
  const ballsG = new Group(); ballsG.add(ballMesh); ballsG.position.y = 0.12
  // the die: silicon sides, circuits on the face that points down at the balls
  const plan = floorplanTexture()
  const sideMat = new MeshStandardMaterial({ color: '#4b4d57', metalness: 0.6, roughness: 0.3 })
  const faceMat = new MeshStandardMaterial({ map: plan, metalness: 0.5, roughness: 0.35 })
  const backMat = new MeshStandardMaterial({ color: '#3c3e46', metalness: 0.7, roughness: 0.25 })
  const die = new Mesh(new BoxGeometry(CHIP.w, 0.36, CHIP.d), [sideMat, sideMat, backMat, faceMat, sideMat, sideMat])
  const dieG = new Group(); dieG.add(die); dieG.position.y = 0.42
  // the black back coat, laser-marked
  const mark = printTexture(['Baochip', 'BAO1X2S4F-ES', '2540', 'A0T6X960'], CHIP.w, CHIP.d, { bg: '#0d0d0f', fg: '#c9c9cf', size: 0.44, logo: true })
  const coat = new Mesh(new BoxGeometry(CHIP.w, 0.08, CHIP.d), [black, black, new MeshStandardMaterial({ map: mark, roughness: 0.55 }), black, black, black])
  const coatG = new Group(); coatG.add(coat); coatG.position.y = 0.64
  // the floorplan's blocks, standing up off the die once it is open (scaled 0 until then)
  const blocks = new Group()
  const blockMeshes: Mesh[] = []
  for (const b of BLOCKS) {
    const mat = new MeshStandardMaterial({ color: new Color(b.color), metalness: b.open ? 0.15 : 0.5, roughness: b.open ? 0.4 : 0.6, emissive: new Color(b.color), emissiveIntensity: b.open ? 0.18 : 0 })
    const mesh = new Mesh(new BoxGeometry(b.x1 - b.x0 - 0.05, b.h, b.z1 - b.z0 - 0.05), mat)
    mesh.geometry.translate(0, b.h / 2, 0)
    mesh.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2)
    mesh.userData = { tip: b.name || 'BIO', info: b.tip, block: b.id }
    blockMeshes.push(mesh); blocks.add(mesh)
  }
  g.add(ballsG, dieG, coatG)
  return { g, ballsG, dieG, coatG, blocks, blockMeshes }
}

// ---------------------------------------------------------------- the whole board

export type Dabao = ReturnType<typeof buildDabao>

export function buildDabao() {
  shared.clear(); geoCache.clear()
  const root = new Group()

  // the board's layers, bottom to top; each is a sheet the board comes apart into
  const sheet = (map: CanvasTexture, y: number, opts: { metal?: boolean; flip?: boolean } = {}) => {
    const mat = new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.5, side: DoubleSide, metalness: opts.metal ? 0.85 : 0.0, roughness: opts.metal ? 0.35 : 0.32, polygonOffset: true, polygonOffsetFactor: -1 })
    const geo = new PlaneGeometry(BOARD.w, BOARD.l)
    geo.rotateX(-Math.PI / 2)
    if (opts.flip) geo.scale(-1, 1, 1)
    const m = new Mesh(geo, mat)
    m.position.y = y
    return m
  }

  // the core: fibreglass with the notches and holes cut, so its edge reads right from the side
  const shape = new Shape()
  const hw = BOARD.w / 2, hl = BOARD.l / 2, r = 0.7
  shape.moveTo(-hw + r, hl)
  shape.lineTo(hw - r, hl); shape.quadraticCurveTo(hw, hl, hw, hl - r)
  shape.lineTo(hw, -hl + r); shape.quadraticCurveTo(hw, -hl, hw - r, -hl)
  shape.lineTo(-hw + r, -hl); shape.quadraticCurveTo(-hw, -hl, -hw, -hl + r)
  shape.lineTo(-hw, hl - r); shape.quadraticCurveTo(-hw, hl, -hw + r, hl)
  const hole = (x: number, z: number, rad: number) => { const p = new Path(); p.absarc(x, -z, rad, 0, Math.PI * 2, true); shape.holes.push(p) }
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) hole(s * PIN_X, pinZ(k), 0.5)
  for (const [x, z] of HOLES) hole(x, z, 1.05)
  const coreGeo = new ExtrudeGeometry(shape, { depth: BOARD.t, bevelEnabled: false, curveSegments: 18 })
  coreGeo.rotateX(-Math.PI / 2)
  coreGeo.translate(0, -BOARD.t, 0)
  const core = new Mesh(coreGeo, new MeshStandardMaterial({ color: '#b5a862', roughness: 0.75, metalness: 0 }))
  // the castellated half-holes on the edges: gold half-tubes
  const halfTube = new CylinderGeometry(0.55, 0.55, BOARD.t + 0.04, 16, 1, true, 0, Math.PI)
  const castle = new InstancedMesh(halfTube, new MeshStandardMaterial({ color: '#e2ad4d', metalness: 1, roughness: 0.3, side: DoubleSide }), 32)
  const mm = new Matrix4(), rot = new Matrix4()
  let n = 0
  for (let k = 0; k < 16; k++) for (const s of [-1, 1]) {
    rot.makeRotationY(s < 0 ? Math.PI / 2 : -Math.PI / 2)
    mm.makeTranslation(s * hw, -BOARD.t / 2, pinZ(k)).multiply(rot)
    castle.setMatrixAt(n++, mm)
  }
  const coreG = new Group(); coreG.add(core, castle)

  const layers = {
    maskBottom: sheet(maskTexture(true), -BOARD.t - 0.03, { flip: true }),
    copperBottom: sheet(copperTexture(true), -BOARD.t - 0.015, { metal: true, flip: true }),
    core: coreG,
    copperTop: sheet(copperTexture(false), 0.012, { metal: true }),
    maskTop: sheet(maskTexture(false), 0.03),
    silk: sheet(silkTexture(), 0.045),
  }
  const layerInfo: Record<keyof typeof layers, { name: string; tip: string; spread: number }> = {
    maskBottom: { name: 'Solder mask (bottom)', tip: 'Green lacquer that keeps solder where it belongs.', spread: -12 },
    copperBottom: { name: 'Copper (bottom)', tip: 'Layer 2: mostly a ground plane, a calm reference for fast signals like USB.', spread: -6.5 },
    core: { name: 'FR-4 core · 1.6 mm', tip: 'Glass fibre and epoxy. The castellated half-holes let you solder the board flat onto another board.', spread: 0 },
    copperTop: { name: 'Copper (top)', tip: 'Layer 1: the traces from the chip out to the 32 pins, the USB pair and the power.', spread: 5 },
    maskTop: { name: 'Solder mask (top)', tip: 'The green you see. Openings only where parts and pins are soldered.', spread: 9.5 },
    silk: { name: 'Silkscreen', tip: 'White ink: pin names, part numbers, the logo.', spread: 14 },
  }
  for (const [k, o] of Object.entries(layers)) {
    o.userData.base = o.position.y
    o.traverse(c => { if ((c as Mesh).isMesh) c.userData = { ...c.userData, tip: layerInfo[k as keyof typeof layers].name, info: layerInfo[k as keyof typeof layers].tip } })
    root.add(o)
  }

  // the parts on top
  const parts: Part[] = []
  const add = (id: string, name: string, tip: string, obj: Object3D, x: number, z: number, ry: number, lift: number, label = false) => {
    at(obj, x, 0.05, z, ry)
    obj.traverse(c => { if ((c as Mesh).isMesh) c.userData = { ...c.userData, tip: name, info: tip } })
    parts.push({ id, name, tip, obj, base: obj.position.clone(), lift, label })
    root.add(obj)
  }
  add('usb', 'USB-C', 'Power in (5 V) and data to the Raspberry Pi: the Pi plays the phone and the network over this cable.', usbC(), 0, -17.45, 0, 15, true)
  add('prog', 'PROG button', 'Held at power-up it keeps the chip in its bootloader for flashing; one press starts our app.', tactSwitch(), -3.8, -10.1, 0, 17, true)
  add('reset', 'RESET button', 'Restarts the chip. The board comes up in its bootloader: the BAOCHIP drive appears.', tactSwitch(), 0.3, 16.9, 0, 17, true)
  add('xtal', 'Crystal · 48 MHz', 'The heartbeat. A quartz sliver ringing at 48 MHz; the chip multiplies it up to run its cores.', crystal(), -4.4, -2.5, 0, 13, true)
  add('reg1', 'Regulator', 'A switching regulator (A15M): turns USB\'s 5 V into a lower supply the chip runs on.', sot(2.9, 1.6, 6, 'A15M'), 3.9, -9.2, Math.PI / 2, 14, true)
  add('reg2', 'Regulator', 'The second switching regulator: the chip wants about 3 V for its pins and memory and 0.85 V for its core.', sot(2.9, 1.6, 6, 'A15M'), -3.75, 4.5, 0, 14, true)
  add('l1', 'Inductor L1', 'Stores energy between the regulator\'s switching pulses.', passive(2.0, 1.25, 1.0, 'ind'), 5.6, -6.9, 0, 12, true)
  add('l2', 'Inductor L2', 'The second regulator\'s inductor.', passive(2.5, 2.0, 1.2, 'ind'), -0.8, 5.5, Math.PI / 2, 12)
  add('u5', 'U5', 'A small support chip by the PROG button.', sot(2.0, 1.25, 6, ''), 0.7, -9.5, Math.PI / 2, 11)
  add('q1', 'Transistor', 'Switches power by the USB connector.', sot(2.9, 1.3, 3, ''), 4.1, -12.7, Math.PI / 2, 11)
  const caps: [number, number, number, number][] = [
    // x, z, rotation, size (0: 0402, 1: 0805, 2: 1206)
    [6.6, -10.3, Math.PI / 2, 2], [5.7, -5.0, 0, 1], [-6.0, 5.0, Math.PI / 2, 2], [-2.6, 7.6, 0, 2], [1.2, 7.4, 0, 1],
    [-2.1, -13.0, Math.PI / 2, 0], [1.9, -12.0, 0, 0], [1.6, -10.9, 0, 0], [2.4, -9.6, Math.PI / 2, 0], [6.3, -12.7, 0, 0], [6.3, -14.3, 0, 0],
    [1.8, -6.6, Math.PI / 3, 0], [-1.6, -4.9, Math.PI / 4, 0], [-4.3, -5.3, 0, 0], [-6.3, -1.4, Math.PI / 2, 0], [-2.7, 1.9, 0, 0],
    [-1.2, 2.2, Math.PI / 4, 0], [0.0, 2.6, Math.PI / 4, 0], [1.0, 3.1, Math.PI / 4, 0], [2.0, 3.5, Math.PI / 4, 0], [3.4, 1.5, Math.PI / 2, 0],
    [2.5, 0.4, Math.PI / 2, 0], [3.4, -4.1, 0, 0], [2.4, -4.0, Math.PI / 3, 0], [2.8, -5.3, Math.PI / 3, 0], [5.4, 4.9, Math.PI / 2, 0],
    [-4.6, 7.4, 0, 0], [-4.6, 8.2, 0, 0], [3.1, -2.6, Math.PI / 4, 0], [-3.0, -4.0, 0, 0],
  ]
  caps.forEach(([x, z, ry, s], i) => {
    const dims = [[1.0, 0.5, 0.35], [2.0, 1.25, 0.6], [3.2, 1.6, 0.9]][s]
    const kind = s === 0 && i % 3 === 1 ? 'res' : 'cap'
    add(`p${i}`, kind === 'cap' ? 'Capacitor' : 'Resistor', kind === 'cap' ? 'Smooths the supply right next to the chip.' : 'Sets a level or limits a current.', passive(dims[0], dims[1], dims[2], kind), x, z, ry, 8 + (i % 5))
  })

  // the chip
  const chip = chipGroup()
  at(chip.g, CHIP.x, 0, CHIP.z, CHIP.rot)
  chip.g.traverse(c => { if ((c as Mesh).isMesh) c.userData = { tip: 'Baochip-1x (U1)', info: 'The chip: a 22 nm RISC-V system-on-chip. Click through the scroll to open it.' } })
  root.add(chip.g)
  chip.blocks.position.y = 0
  chip.dieG.add(chip.blocks)
  // the blocks sit on the die's face (its underside); they are flipped up with it
  chip.blocks.position.y = -0.18
  chip.blocks.rotation.x = Math.PI
  chip.blocks.scale.set(1, 0.001, 1)

  // every material, so the rest of the board can fade back while the chip is opened
  const restMats: Material[] = []
  root.traverse(o => {
    if (!(o as Mesh).isMesh || isInside(o, chip.g)) return
    const mats = ([] as Material[]).concat((o as Mesh).material as Material | Material[])
    mats.forEach(m => { if (!restMats.includes(m)) restMats.push(m) })
  })

  return { root, parts, layers, layerInfo, chip, restMats }
}

function isInside(o: Object3D, parent: Object3D) {
  for (let p: Object3D | null = o; p; p = p.parent) if (p === parent) return true
  return false
}

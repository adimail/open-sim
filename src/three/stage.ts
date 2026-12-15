// A small harness for the landing page's lit 3D scene: renderer, studio lighting, resize, a drag to
// turn, and clean-up. Built to stay smooth:
//   - draws only while on screen, and only when something changed (the frame says so, or the
//     pointer, the drag or the size did): a still scene costs nothing
//   - drops its resolution a step if frames run slow, and never draws above 1.25× on a desktop
//     or 1.5× on a phone (antialiasing keeps edges clean; above that the board is pixel-bound)
//   - compiles every shader before the first frame it shows, so the first scroll doesn't stall
import { ACESFilmicToneMapping, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { isTouch } from '../lib/noise'

export type Stage = {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  /** Where the pointer is over the canvas, -1..1 each way, and whether it moved since last frame. */
  pointer: { x: number; y: number; inside: boolean; moved: boolean }
  /** How far the user has dragged the model round, in radians, eased. */
  drag: { yaw: number; pitch: number }
  /** Size of the canvas in CSS pixels. */
  size: { w: number; h: number }
  /** Compile every shader in the scene off the critical path; resolves when done. */
  warm: () => Promise<void>
  /** Bake the studio reflections (a few tens of ms of GPU work: call it in its own idle moment). */
  light: () => void
  /** Begin running frames (until then `frame` is never called, so the scene can still be half-built). */
  start: () => void
  dispose: () => void
}

/**
 * Mount a stage into `host`. `frame(dt, t)` runs every animation frame while the host is on screen
 * and returns true if the picture changed (then it is drawn).
 */
export function createStage(host: HTMLElement, frame: (dt: number, t: number) => boolean, opts: { onClick?: (x: number, y: number) => void; fov?: number } = {}): Stage {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false })
  const maxPR = Math.min(isTouch ? 1.5 : 1.25, window.devicePixelRatio || 1)
  let pr = maxPR
  renderer.setPixelRatio(pr)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const cv = renderer.domElement
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y'
  host.appendChild(cv)

  const scene = new Scene()

  const camera = new PerspectiveCamera(opts.fov ?? 32, 1, 1, 1500)
  const size = { w: 1, h: 1 }
  let dirty = true
  const resize = () => {
    size.w = host.clientWidth || 1; size.h = host.clientHeight || 1
    renderer.setSize(size.w, size.h, false)
    camera.aspect = size.w / size.h
    camera.updateProjectionMatrix()
    dirty = true
  }
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(host)

  // pointer and drag
  const pointer = { x: 0, y: 0, inside: false, moved: false }
  const drag = { yaw: 0, pitch: 0 }
  const want = { yaw: 0, pitch: 0 }
  let down: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null
  let rect = cv.getBoundingClientRect()
  const local = (e: PointerEvent) => ({ x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -(((e.clientY - rect.top) / rect.height) * 2 - 1) })
  const onEnter = () => { rect = cv.getBoundingClientRect() }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    const p = local(e)
    pointer.x = p.x; pointer.y = p.y; pointer.inside = true; pointer.moved = true
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y
      if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true
      want.yaw = down.yaw + dx * 0.008
      want.pitch = Math.max(-0.6, Math.min(0.6, down.pitch + dy * 0.005))
    }
  }
  const onDown = (e: PointerEvent) => {
    // a finger drags the page, not the model: only mice and pens turn it
    if (e.pointerType === 'touch') return
    rect = cv.getBoundingClientRect()
    down = { x: e.clientX, y: e.clientY, yaw: want.yaw, pitch: want.pitch, moved: false }
    cv.setPointerCapture(e.pointerId)
    cv.style.cursor = 'grabbing'
  }
  const onUp = (e: PointerEvent) => {
    if (opts.onClick && (e.pointerType === 'touch' || (down && !down.moved))) { rect = cv.getBoundingClientRect(); const p = local(e); opts.onClick(p.x, p.y) }
    down = null
    cv.style.cursor = ''
  }
  const onLeave = () => { pointer.inside = false; pointer.moved = true }
  cv.addEventListener('pointerenter', onEnter)
  cv.addEventListener('pointermove', onMove, { passive: true })
  cv.addEventListener('pointerdown', onDown)
  cv.addEventListener('pointerup', onUp)
  cv.addEventListener('pointerleave', onLeave)

  // draw only while on screen
  let visible = false, raf = 0, last = performance.now(), t = 0
  let ready = false
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible) { rect = cv.getBoundingClientRect(); dirty = true }
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
  })
  io.observe(host)

  // frame-time watch: step the resolution down only if most frames ran slow in two windows in a row
  // (one stall, a tab switch or a busy moment elsewhere must not cost the picture its sharpness)
  let slowN = 0, seenN = 0, strikes = 0
  function tick(now: number) {
    raf = 0
    if (!visible || !ready) return
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt
    const k = Math.min(1, dt * 6)
    const dy = want.yaw - drag.yaw, dp = want.pitch - drag.pitch
    drag.yaw += dy * k
    drag.pitch += dp * k
    // let go, the model drifts slowly back to where the story wants it
    if (!down) { want.yaw *= 1 - dt * 0.35; want.pitch *= 1 - dt * 0.35 }
    const turning = Math.abs(dy) + Math.abs(dp) > 1e-4
    const changed = frame(dt, t)
    if (ready && (changed || turning || pointer.moved || dirty)) {
      renderer.render(scene, camera)
      dirty = false
      seenN++
      if (dt > 0.021) slowN++
      if (seenN === 90) {
        strikes = slowN > 54 ? strikes + 1 : 0
        if (strikes >= 2 && pr > 1) { pr = Math.max(1, pr - 0.25); renderer.setPixelRatio(pr); resize(); strikes = 0 }
        slowN = 0; seenN = 0
      }
    }
    pointer.moved = false
    raf = requestAnimationFrame(tick)
  }

  return {
    renderer, scene, camera, pointer, drag, size,
    light() {
      const pmrem = new PMREMGenerator(renderer)
      const env = new RoomEnvironment()
      scene.environment = pmrem.fromScene(env, 0.04).texture
      env.dispose()
      pmrem.dispose()
    },
    async warm() {
      try { await renderer.compileAsync(scene, camera) } catch { /* the first render compiles instead */ }
    },
    start() {
      ready = true; dirty = true
      if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
    },
    dispose() {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect()
      cv.removeEventListener('pointerenter', onEnter); cv.removeEventListener('pointermove', onMove)
      cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointerup', onUp); cv.removeEventListener('pointerleave', onLeave)
      const seen = new Set<unknown>()
      scene.traverse(o => {
        const m = o as unknown as { geometry?: { dispose(): void }; material?: unknown }
        if (m.geometry && !seen.has(m.geometry)) { seen.add(m.geometry); m.geometry.dispose() }
        const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as { dispose(): void; map?: { dispose(): void } | null }[]
        mats.forEach(x => { if (seen.has(x)) return; seen.add(x); x.map?.dispose(); x.dispose() })
      })
      scene.environment?.dispose()
      renderer.dispose()
      cv.remove()
    },
  }
}

/** 0 before a, 1 after b, smooth between. */
export const span = (p: number, a: number, b: number) => {
  const x = Math.max(0, Math.min(1, (p - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

import { useEffect, useRef } from 'react'
import { isTouch } from '../lib/noise'

/**
 * A crosshair for fine pointers: a hairline cross that inverts what's under it, with its own
 * coordinates trailing behind, and a box that opens around anything clickable.
 */
export function Cursor() {
  const dot = useRef<HTMLDivElement>(null)
  const tag = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (isTouch) return
    document.documentElement.classList.add('has-cursor')
    let raf = 0
    const p = { x: -100, y: -100 }, q = { x: -100, y: -100 }
    let hot = false
    const move = (e: PointerEvent) => {
      p.x = e.clientX; p.y = e.clientY
      const t = e.target as Element | null
      hot = !!t?.closest?.('a, button, [tabindex], summary')
    }
    const tick = () => {
      q.x += (p.x - q.x) * 0.35; q.y += (p.y - q.y) * 0.35
      if (dot.current) {
        dot.current.style.transform = `translate3d(${q.x}px, ${q.y}px, 0)`
        dot.current.classList.toggle('is-hot', hot)
      }
      if (tag.current) tag.current.textContent = `${String(Math.round(p.x)).padStart(4, '0')} · ${String(Math.round(p.y)).padStart(4, '0')}`
      raf = requestAnimationFrame(tick)
    }
    window.addEventListener('pointermove', move)
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('pointermove', move); document.documentElement.classList.remove('has-cursor') }
  }, [])
  if (isTouch) return null
  return (
    <div ref={dot} className="cursor" aria-hidden="true">
      <span className="cursor-x" /><span className="cursor-y" /><span className="cursor-box" />
      <span ref={tag} className="cursor-tag coord" />
    </div>
  )
}

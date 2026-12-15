import { useEffect, useRef, type ElementType, type ReactNode } from 'react'
import { reducedMotion } from '../lib/scroll'

const GLYPHS = '█▓▒░#%&*+=-/<>[]{}01ABCDEFGHJKLMNPRSTUVWXYZ'

/**
 * Mono text that decodes itself: glyphs churn and settle left to right when it scrolls into
 * view, and again on hover. Width stays fixed while it churns.
 */
export function Scramble({ text, as: Tag = 'span', className = '', delay = 0, speed = 1, hover = true }: {
  text: string; as?: ElementType; className?: string; delay?: number; speed?: number; hover?: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (reducedMotion) { el.textContent = text; return }
    let raf = 0, t0 = 0
    const run = () => {
      cancelAnimationFrame(raf)
      t0 = performance.now() + delay * 1000
      const step = (now: number) => {
        const k = (now - t0) / (700 / speed + text.length * 22 / speed)
        let out = ''
        for (let i = 0; i < text.length; i++) {
          const c = text[i]
          const reveal = k * (text.length + 6) - i
          if (c === ' ' || c === '\n' || reveal > 6) out += c
          else if (reveal < 0) out += k < 0 ? ' ' : ' '
          else out += GLYPHS[(Math.random() * GLYPHS.length) | 0]
        }
        el.textContent = out
        if (k < 1) raf = requestAnimationFrame(step)
        else el.textContent = text
      }
      raf = requestAnimationFrame(step)
    }
    el.textContent = text.replace(/[^\s]/g, ' ')
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { run(); io.disconnect() } }, { threshold: 0.2 })
    io.observe(el)
    const enter = () => { if (hover) { t0 = 0; run() } }
    el.addEventListener('pointerenter', enter)
    return () => { cancelAnimationFrame(raf); io.disconnect(); el.removeEventListener('pointerenter', enter) }
  }, [text, delay, speed, hover])
  return <Tag ref={ref} className={className} aria-label={text}>{text}</Tag>
}

/** Splits a string into one span per character (class `ch`), keeping spaces. */
export function Chars({ text, className = '', charClass = '' }: { text: string; className?: string; charClass?: string }) {
  return (
    <span className={className} aria-label={text}>
      {Array.from(text).map((c, i) => (
        <span key={i} aria-hidden="true" className={`ch ${charClass}`} data-i={i}>{c}</span>
      ))}
    </span>
  )
}

/** Lines that slide up out of their own masks (animate `.mask-inner`). */
export function Lines({ lines, className = '', innerClass = '' }: { lines: ReactNode[]; className?: string; innerClass?: string }) {
  return (
    <span className={className}>
      {lines.map((l, i) => <span key={i} className="mask-line"><span className={`mask-inner ${innerClass}`}>{l}</span></span>)}
    </span>
  )
}

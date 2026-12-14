import { useEffect, useRef, useState } from 'react'
import { reducedMotion } from '../lib/scroll'

const HEX = '0123456789abcdef'

/** Hex-like text that churns, then settles left to right into its real value when seen. */
export function Scramble({ text, className, speed = 28, run }: {
  text: string; className?: string; speed?: number; run?: unknown
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [out, setOut] = useState(reducedMotion ? text : text.replace(/[^\s]/g, '·'))

  useEffect(() => {
    if (reducedMotion) { setOut(text); return }
    const el = ref.current
    if (!el) return
    let raf = 0, started = false
    const go = () => {
      started = true
      const t0 = performance.now()
      const tick = (now: number) => {
        const done = Math.floor((now - t0) / speed)
        let s = ''
        for (let i = 0; i < text.length; i++) {
          const c = text[i]
          s += i < done || c === ' ' ? c : HEX[(Math.random() * 16) | 0]
        }
        setOut(s)
        if (done < text.length) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !started) go() }, { threshold: 0.4 })
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [text, speed, run])

  return <span ref={ref} className={className} aria-label={text}>{out}</span>
}

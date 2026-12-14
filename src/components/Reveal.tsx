import { useLayoutEffect, useRef, type ReactNode, type ElementType } from 'react'
import { gsap, reducedMotion } from '../lib/scroll'

/** Headline whose lines slide up out of a mask when it scrolls into view. */
export function Reveal({ lines, as: Tag = 'h2', className, delay = 0 }: {
  lines: ReactNode[]; as?: ElementType; className?: string; delay?: number
}) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion || !ref.current) return
    const ctx = gsap.context(() => {
      gsap.from(ref.current!.querySelectorAll('.split-inner'), {
        yPercent: 115, rotate: 2, duration: 1.2, ease: 'expo.out', stagger: 0.09, delay,
        scrollTrigger: { trigger: ref.current, start: 'top 85%' },
      })
    }, ref)
    return () => ctx.revert()
  }, [delay])
  return (
    <Tag ref={ref} className={className}>
      {lines.map((l, i) => (
        <span className="split-line" key={i}><span className="split-inner">{l}</span></span>
      ))}
    </Tag>
  )
}

/** Fades and lifts any block in when it enters the screen. */
export function Rise({ children, className, y = 40, stagger = 0 }: {
  children: ReactNode; className?: string; y?: number; stagger?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion || !ref.current) return
    const ctx = gsap.context(() => {
      const targets = stagger ? ref.current!.children : ref.current
      gsap.from(targets, {
        y, opacity: 0, duration: 1.1, ease: 'expo.out', stagger,
        scrollTrigger: { trigger: ref.current, start: 'top 88%' },
      })
    }, ref)
    return () => ctx.revert()
  }, [y, stagger])
  return <div ref={ref} className={className}>{children}</div>
}

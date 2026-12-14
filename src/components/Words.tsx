import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { gsap, reducedMotion, SCRUB } from '../lib/scroll'

/**
 * A statement whose words light up one by one as you scroll through it.
 * Pass plain strings, or [text, className] for an accented run (e.g. italic, coloured).
 */
export function Words({ parts, className, start = 'top 80%', end = 'top 30%', trigger }: {
  parts: (string | [string, string])[]; className?: string; start?: string; end?: string; trigger?: string
}) {
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (reducedMotion || !ref.current) return
    const ctx = gsap.context(() => {
      gsap.fromTo(ref.current!.querySelectorAll('[data-word]'), { opacity: 0.12 }, {
        opacity: 1, stagger: 0.1, ease: 'none',
        scrollTrigger: { trigger: trigger ?? ref.current, start, end, scrub: SCRUB },
      })
    }, ref)
    return () => ctx.revert()
  }, [start, end, trigger])

  const plain = parts.map(p => (typeof p === 'string' ? p : p[0])).join(' ')
  const out: ReactNode[] = []
  parts.forEach((p, pi) => {
    const [text, cls] = typeof p === 'string' ? [p, ''] : p
    text.split(' ').filter(Boolean).forEach((w, wi) => {
      out.push(<span key={`${pi}-${wi}`} data-word="" className={`inline-block ${cls}`}>{w}</span>, ' ')
    })
  })
  return (
    <p ref={ref} className={className}>
      <span className="sr-only">{plain}</span>
      <span aria-hidden="true">{out}</span>
    </p>
  )
}

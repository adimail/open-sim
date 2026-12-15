import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { gsap, lockScroll, reducedMotion, scrollTo } from '../lib/scroll'
import { REPO } from '../lib/content'
import { Link, ROUTES } from '../lib/router'
import { RollText } from './RollText'

export type MenuItem = { id: string; label: string }

/**
 * The page's index, over everything but the header: the screen sinks to a translucent black and
 * the sections rise in, numbered, the one you're in marked. Pick one and the page glides there.
 * Esc, a click on the dark, or the header's button closes it.
 */
export function Menu({ open, onClose, items, current, page }: {
  open: boolean; onClose: () => void; items: readonly MenuItem[]; current: number; page: 'home' | 'paper'
}) {
  const root = useRef<HTMLDivElement>(null)
  const tl = useRef<gsap.core.Timeline | null>(null)
  const first = useRef<HTMLButtonElement>(null)
  const ctx = useRef<gsap.Context | null>(null)

  // the timeline is built the first time the menu opens, not at load: its rows' styles are read
  // back to tween from, and nobody should pay for that while the page is starting up
  useLayoutEffect(() => {
    tl.current = null
    ctx.current = gsap.context(() => { gsap.set(root.current, { autoAlpha: 0 }) }, root)
    return () => { ctx.current?.revert(); ctx.current = null }
  }, [items])

  useEffect(() => {
    if (open && !tl.current) ctx.current?.add(() => {
      tl.current = gsap.timeline({ paused: true })
        .to(root.current, { autoAlpha: 1, duration: reducedMotion ? 0.01 : 0.45, ease: 'power2.out' })
        .from('.mn-row', { yPercent: 70, opacity: 0, duration: reducedMotion ? 0.01 : 0.6, ease: 'expo.out', stagger: 0.035 }, 0.1)
        .from('.mn-foot', { opacity: 0, duration: 0.4 }, 0.35)
    })
    const t = tl.current
    if (!t) return
    if (open) {
      lockScroll(true)
      t.timeScale(1).play()
      first.current?.focus({ preventScroll: true })
    } else {
      t.timeScale(1.8).reverse()
      lockScroll(false)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, onClose])

  useEffect(() => () => lockScroll(false), [])

  const go = (id: string) => {
    // release the page first (a held page ignores scrolls), then glide while the menu fades
    lockScroll(false)
    onClose()
    scrollTo(`#${id}`, page === 'paper' ? -110 : 0)
  }

  const pad = (n: number) => String(n).padStart(2, '0')
  // The list fills the space between the header and the links below it, every row an equal
  // share, and the type is sized from that share: every item fits, whatever the screen's height.
  // Long lists (the whitepaper's 15) take two columns on wide screens.
  const many = items.length > 10
  const rows = items.length, rowsMd = many ? Math.ceil(items.length / 2) : items.length
  const fit = (n: number, vw: number) => `clamp(16px, min(${vw}vw, calc((100svh - 190px) / ${n} * 0.56)), 56px)`
  const vars = {
    '--rows': rows, '--rows-md': rowsMd,
    '--fs': fit(rows, many ? 5.6 : 7.4), '--fs-md': fit(rowsMd, many ? 2.6 : 3.8),
  } as CSSProperties
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label="Sections" aria-hidden={!open}
      className="fixed inset-0 z-[79] bg-ink/90 backdrop-blur-[6px] text-bone invisible" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <nav className="h-full overflow-y-auto px-[var(--pad)] pt-[80px] pb-6 flex flex-col" style={vars} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        <ol className={`w-full mx-auto max-w-[1100px] flex-1 grid gap-x-16 grid-rows-[repeat(var(--rows),minmax(0,1fr))] md:grid-rows-[repeat(var(--rows-md),minmax(0,1fr))] ${many ? 'md:grid-cols-2 md:grid-flow-col' : ''}`}>
          {items.map((it, i) => (
            <li key={it.id} className="mn-row border-b border-bone/15 flex min-h-[30px]">
              <button ref={i === 0 ? first : undefined} onClick={() => go(it.id)}
                className={`group w-full flex items-center gap-4 md:gap-6 text-left transition-colors ${i === current ? 'text-acid' : 'hover:text-acid'}`}>
                <span className="label w-8 shrink-0 opacity-60">{pad(i + 1)}</span>
                <span className="loud loud-narrow leading-[1] text-[length:var(--fs)] md:text-[length:var(--fs-md)] truncate">
                  <RollText text={it.label} />
                </span>
                {i === current && <span className="label ml-auto shrink-0 max-md:hidden">YOU ARE HERE</span>}
              </button>
            </li>
          ))}
        </ol>
        <div className="mn-foot w-full mx-auto max-w-[1100px] mt-6 shrink-0 flex flex-wrap gap-x-8 gap-y-3 label text-bone/70">
          {page === 'home'
            ? <Link to={ROUTES.paper} className="group hover:text-bone" onClick={onClose}><RollText text="Read the whitepaper →" /></Link>
            : <Link to={ROUTES.home} className="group hover:text-bone" onClick={onClose}><RollText text="← Back to the story" /></Link>}
          <a href={REPO} target="_blank" rel="noreferrer" className="group hover:text-bone">[ <RollText text="GitHub" /> ]</a>
          <span className="ml-auto max-md:hidden">ESC TO CLOSE</span>
        </div>
      </nav>
    </div>
  )
}

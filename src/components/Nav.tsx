import { useEffect, useRef, useState } from 'react'
import { REPO, WP_TOC } from '../lib/content'
import { Link, ROUTES, navigate } from '../lib/router'
import { scrollTo, ScrollTrigger } from '../lib/scroll'
import { RollText } from './RollText'

/** The landing page's four sections, in order; the header counter reads 001 — 004 from these. */
export const SECTIONS = [
  { id: 'top', label: 'Story' },
  { id: 'industries', label: 'Industries' },
  { id: 'proof', label: 'Proof' },
  { id: 'open-sim', label: 'Open SIM' },
] as const

const LEARN = WP_TOC.filter(t => ['sim', 'handshake', 'lifecycle', 'fit', 'limits'].includes(t.id))

const Chevron = () => (
  <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" className="nav-chev"><path d="M2 3.5 L5 6.5 L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
)

/**
 * Header after the reference: heavy wordmark with a two-line tagline, small uppercase links,
 * a bracketed call to action, a hairline underneath, and a section counter below it.
 */
export function Nav({ page }: { page: 'home' | 'paper' }) {
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [atEnd, setAtEnd] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  // the counter follows whichever section covers the middle of the screen
  useEffect(() => {
    if (page !== 'home') return
    let sts: ScrollTrigger[] = []
    const id = requestAnimationFrame(() => {
      sts = SECTIONS.map((s, i) => ScrollTrigger.create({
        trigger: `#${s.id}`, start: i === SECTIONS.length - 1 ? 'top 85%' : 'top 50%', end: i === SECTIONS.length - 1 ? 'bottom top' : 'bottom 50%',
        onToggle: st => { if (st.isActive) { setIndex(i); setAtEnd(i === SECTIONS.length - 1) } },
      }))
    })
    return () => { cancelAnimationFrame(id); sts.forEach(s => s.kill()) }
  }, [page])

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc) }
  }, [open])

  const go = (id: string) => {
    if (page === 'home') scrollTo(`#${id}`)
    else { navigate(ROUTES.home); setTimeout(() => scrollTo(`#${id}`), 120) }
  }
  const learn = (id: string) => {
    setOpen(false)
    if (page === 'paper') scrollTo(`#${id}`, -110)
    else { navigate(ROUTES.paper); setTimeout(() => scrollTo(`#${id}`, -110), 160) }
  }

  const pad = (n: number) => String(n).padStart(3, '0')

  return (
    <>
      <header className="site-head">
        <div className="site-head-row">
          <Link to={ROUTES.home} className="flex items-center gap-4" aria-label="Open SIM home">
            <span className="wordmark">OPEN SIM</span>
            <span className="hidden sm:block tagline">The SIM you can check,<br />not just trust.</span>
          </Link>

          <nav className="hidden lg:flex items-center gap-10" aria-label="Main">
            {SECTIONS.slice(1, 3).map(s => (
              <button key={s.id} className="nav-link group" onClick={() => go(s.id)}><RollText text={s.label} /></button>
            ))}
            <div ref={menu} className="relative">
              <button className={`nav-link group ${open ? 'is-open' : ''}`} onClick={() => setOpen(v => !v)} aria-expanded={open} aria-haspopup="true">
                <RollText text="Learn" /><Chevron />
              </button>
              <div className={`nav-menu ${open ? 'is-open' : ''}`} role="menu">
                {LEARN.map(t => (
                  <button key={t.id} role="menuitem" onClick={() => learn(t.id)} className="nav-menu-item">{t.t}</button>
                ))}
                <Link to={ROUTES.paper} onClick={() => setOpen(false)} className="nav-menu-item nav-menu-all">Read the whitepaper →</Link>
              </div>
            </div>
          </nav>

          <div className="flex items-center gap-8">
            <Link to={ROUTES.paper} className={`nav-link group hidden sm:inline-flex ${page === 'paper' ? 'is-active' : ''}`}><RollText text="Whitepaper" /></Link>
            <a href={REPO} target="_blank" rel="noreferrer" className="nav-cta group">[ <RollText text="GitHub" /> ]</a>
          </div>
        </div>
        <div className="site-head-sub">
          <span className="mono">{page === 'home' ? <>{pad(index + 1)} — {pad(SECTIONS.length)}</> : <>Whitepaper — v1</>}</span>
        </div>
      </header>

      {page === 'home' && (
        <button className={`scroll-cue group ${atEnd ? 'is-gone' : ''}`} onClick={() => go(SECTIONS[Math.min(index + 1, SECTIONS.length - 1)].id)}>
          <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M7 1 V14 M2 9 L7 14 L12 9" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          <span>{index === 0 ? 'Discover more' : 'Scroll'}</span>
        </button>
      )}
    </>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { CHAPTERS, REPO, WP_TOC } from '../lib/content'
import { Link, ROUTES } from '../lib/router'
import { ScrollTrigger } from '../lib/scroll'
import { RollText } from './RollText'
import { Scramble } from './Type'
import { Menu, type MenuItem } from './Menu'
import { PAGE_READY } from '../lib/ready'

const SECTIONS: Record<'home' | 'paper', readonly MenuItem[]> = {
  home: CHAPTERS,
  paper: WP_TOC.map(s => ({ id: s.id, label: s.t })),
}

/**
 * The header: mascot and name on the left, the section you're in at the centre (decoding itself on
 * every change), two ways out on the right. The centre is also the way into the page's index (the
 * Menu); on phones it is all the header holds besides the name, as MENU in the right corner. The header inverts against whatever is under it, so it
 * can't carry a background; on phones it slides away while you scroll down instead.
 */
export function Nav({ page }: { page: 'home' | 'paper' }) {
  const items = SECTIONS[page]
  const [i, setI] = useState(0)
  const [away, setAway] = useState(false)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  // phones: out of the way while reading down, back on any scroll up (CSS limits it to small screens)
  useEffect(() => {
    const st = ScrollTrigger.create({
      start: 0, end: 'max',
      onUpdate: s => setAway(s.direction === 1 && s.scroll() > 140),
    })
    return () => st.kill()
  }, [page])

  // which section you're in; the sections arrive in their own download, so wait for the page
  useEffect(() => {
    setI(0)
    let sts: ScrollTrigger[] = []
    const track = () => {
      sts.forEach(s => s.kill())
      sts = items.map((c, k) => ScrollTrigger.create({
        trigger: `#${c.id}`, start: 'top 50%', end: 'bottom 50%',
        onToggle: s => { if (s.isActive) setI(k) },
      }))
    }
    if (document.getElementById(items[0].id)) track()
    window.addEventListener(PAGE_READY, track)
    return () => { window.removeEventListener(PAGE_READY, track); sts.forEach(s => s.kill()) }
  }, [items])

  const pad = (n: number) => String(n).padStart(2, '0')
  const count = `[${pad(i + 1)}/${pad(items.length)}]`
  return (
    <>
      <Menu open={open} onClose={close} items={items} current={i} page={page} />
      <header className={`nav ${away && !open ? 'is-away' : ''} fixed inset-x-0 top-0 z-[80] px-[var(--pad)] h-[64px] grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-center text-bone mix-blend-difference`}>
        <Link to={ROUTES.home} className="flex items-center gap-3 group w-max" aria-label="Open SIM home" onClick={close}>
          <span className="stag-mark w-7 transition-transform duration-500 group-hover:-rotate-6" />
          <span className="mono font-bold text-[13px] tracking-[0.06em]">OPEN SIM</span>
        </Link>

        {/* the way into the index: the section name at the centre on wide screens; on phones the
            only thing in the right corner (the menu itself carries the whitepaper and GitHub) */}
        <button onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="dialog"
          className="group label flex items-center gap-3 py-2 -my-2 max-md:-mr-1 md:px-3 justify-self-end md:justify-self-auto cursor-pointer">
          {open ? (
            <span className="flex items-center gap-3"><span className="mn-x" aria-hidden="true" />CLOSE</span>
          ) : (
            <>
              <span className="hidden md:inline">{count}</span>
              <span className="hidden md:inline"><Scramble key={`${page}-${i}`} text={items[i].label.toUpperCase()} hover={false} speed={2} /></span>
              <span className="md:hidden">MENU</span>
              <span className="mn-burger" aria-hidden="true"><i /><i /></span>
            </>
          )}
        </button>

        <nav className="max-md:hidden flex items-center gap-8 justify-self-end label" aria-label="Main">
          {page === 'home'
            ? <Link to={ROUTES.paper} className="group" onClick={close}><RollText text="Whitepaper" /></Link>
            : <Link to={ROUTES.home} className="group" onClick={close}><RollText text="← Story" /></Link>}
          <a href={REPO} target="_blank" rel="noreferrer" className="group whitespace-nowrap">[ <RollText text="GitHub" /> ]</a>
        </nav>
      </header>
    </>
  )
}

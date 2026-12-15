import { useEffect, useState } from 'react'
import { CHAPTERS, REPO } from '../lib/content'
import { Link, ROUTES } from '../lib/router'
import { ScrollTrigger } from '../lib/scroll'
import { RollText } from './RollText'
import { Scramble } from './Type'
import { PAGE_READY } from '../lib/ready'

/**
 * The header: mascot and name on the left, the chapter you're in at the centre (decoding itself on
 * every change), two ways out on the right. It inverts against whatever is under it, so it can't
 * carry a background; on phones it slides away while you scroll down instead.
 */
export function Nav({ page }: { page: 'home' | 'paper' }) {
  const [i, setI] = useState(0)
  const [away, setAway] = useState(false)

  // phones: out of the way while reading down, back on any scroll up (CSS limits it to small screens)
  useEffect(() => {
    const st = ScrollTrigger.create({
      start: 0, end: 'max',
      onUpdate: s => setAway(s.direction === 1 && s.scroll() > 140),
    })
    return () => st.kill()
  }, [page])

  // the chapters arrive in their own download, so wait for the page to say it is mounted
  useEffect(() => {
    if (page !== 'home') return
    let sts: ScrollTrigger[] = []
    const track = () => {
      sts.forEach(s => s.kill())
      sts = CHAPTERS.map((c, k) => ScrollTrigger.create({
        trigger: `#${c.id}`, start: 'top 50%', end: 'bottom 50%',
        onToggle: s => { if (s.isActive) setI(k) },
      }))
    }
    if (document.getElementById(CHAPTERS[0].id)) track()
    window.addEventListener(PAGE_READY, track)
    return () => { window.removeEventListener(PAGE_READY, track); sts.forEach(s => s.kill()) }
  }, [page])

  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <header className={`nav ${away ? 'is-away' : ''} fixed inset-x-0 top-0 z-[80] px-[var(--pad)] h-[64px] grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-center text-bone mix-blend-difference`}>
      <Link to={ROUTES.home} className="flex items-center gap-3 group w-max" aria-label="Open SIM home">
        <span className="stag-mark w-7 transition-transform duration-500 group-hover:-rotate-6" />
        <span className="mono font-bold text-[13px] tracking-[0.06em]">OPEN SIM</span>
      </Link>

      <div className="label hidden md:flex items-center gap-3">
        {page === 'home' ? (
          <>
            <span>[{pad(i + 1)}/{pad(CHAPTERS.length)}]</span>
            <Scramble key={i} text={CHAPTERS[i].label.toUpperCase()} hover={false} speed={2} />
          </>
        ) : <span>[WHITEPAPER · V1]</span>}
      </div>

      <nav className="flex items-center gap-6 md:gap-8 justify-self-end label" aria-label="Main">
        {page === 'home'
          ? <Link to={ROUTES.paper} className="group"><RollText text="Whitepaper" /></Link>
          : <Link to={ROUTES.home} className="group"><RollText text="← Story" /></Link>}
        <a href={REPO} target="_blank" rel="noreferrer" className="group whitespace-nowrap">[ <RollText text="GitHub" /> ]</a>
      </nav>
    </header>
  )
}

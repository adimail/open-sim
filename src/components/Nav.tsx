import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { NAV, REPO } from '../lib/content'
import { scrollTo, ScrollTrigger } from '../lib/scroll'

/**
 * Floating pill nav. It also behaves like the SIM: every new section you reach raises the
 * sequence number (SQN). Scroll back to a section you've seen and it flags a replay,
 * exactly the check the chip runs on every challenge.
 */
export function Nav() {
  const [active, setActive] = useState(0)
  const [sqn, setSqn] = useState(0)
  const [replay, setReplay] = useState(false)

  useEffect(() => {
    let highest = 0, timer = 0
    const triggers = NAV.map((n, i) => ScrollTrigger.create({
      trigger: `#${n.id}`,
      start: 'top 55%',
      end: 'bottom 55%',
      onToggle: s => {
        if (!s.isActive) return
        setActive(i)
        if (i > highest) { highest = i; setSqn(i) }
        else if (i < highest) {
          setReplay(true)
          clearTimeout(timer)
          timer = window.setTimeout(() => setReplay(false), 1600)
        }
      },
    }))
    return () => { triggers.forEach(t => t.kill()); clearTimeout(timer) }
  }, [])

  return (
    <nav className="nav" aria-label="Sections">
      <button className="nav-mark" onClick={() => scrollTo(0)} aria-label="Back to top">
        <svg viewBox="0 0 32 32" width="18" height="18"><path d="M8 3h12l6 6v20H8z" fill="none" stroke="currentColor" strokeWidth="2.5" /><rect x="12" y="13" width="10" height="10" rx="1.5" fill="var(--signal)" /></svg>
      </button>
      <div className="nav-pill">
        {NAV.slice(1).map((n, i) => (
          <button key={n.id} className={active === i + 1 ? 'on' : ''} onClick={() => scrollTo(`#${n.id}`)}>
            {active === i + 1 && <motion.span layoutId="nav-bg" className="nav-bg" transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }} />}
            <span>{n.label}</span>
          </button>
        ))}
        <a className="nav-gh" href={REPO} target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
      <div className={`nav-sqn mono ${replay ? 'bad' : ''}`}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={replay ? 'r' : sqn} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.2 }}>
            {replay ? 'REPLAY · DC' : `SQN ${String(sqn).padStart(12, '0')}`}
          </motion.span>
        </AnimatePresence>
      </div>
    </nav>
  )
}

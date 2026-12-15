import { useLayoutEffect } from 'react'
import { resetScroll, startScroll, ScrollTrigger } from './lib/scroll'
import { ROUTES, usePath } from './lib/router'
import { Nav } from './components/Nav'
import { OpenSimMark } from './components/OpenSimMark'
import { Story } from './landing/Story'
import { Industries } from './landing/Industries'
import { Proof } from './landing/Proof'
import { Whitepaper } from './whitepaper/Whitepaper'

const TITLES = {
  home: 'Open SIM: the SIM you can check',
  paper: 'How Open SIM works · Whitepaper',
}

/**
 * Two pages. The landing page (/) is four sections: the morphing SIM story, industries, proof,
 * and the particle wordmark. The whitepaper (/how-it-works) carries the detail.
 */
export function App() {
  const path = usePath()
  const page = path === ROUTES.paper ? 'paper' : 'home'

  useLayoutEffect(() => { startScroll() }, [])

  useLayoutEffect(() => {
    document.title = TITLES[page]
    resetScroll()
    // fonts and the new page change heights, so re-measure pinned sections once they're in
    const id = requestAnimationFrame(() => ScrollTrigger.refresh())
    document.fonts.ready.then(() => ScrollTrigger.refresh())
    return () => cancelAnimationFrame(id)
  }, [page])

  return (
    <>
      <Nav key={`nav-${page}`} page={page} />
      {page === 'home' ? (
        <main key="home">
          <Story />
          <Industries />
          <Proof />
          <OpenSimMark id="open-sim" />
        </main>
      ) : (
        <main key="paper">
          <Whitepaper />
          <OpenSimMark />
        </main>
      )}
    </>
  )
}

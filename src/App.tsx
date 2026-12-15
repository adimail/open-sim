import { useLayoutEffect } from 'react'
import { resetScroll, startScroll, scrollTo, ScrollTrigger } from './lib/scroll'
import { ROUTES, usePath } from './lib/router'
import { introFinished } from './lib/intro'
import { Nav } from './components/Nav'
import { Cursor } from './components/Cursor'
import { Intro } from './components/Intro'
import { Footer } from './components/Footer'
import { Hero } from './landing/Hero'
import { BlackBox } from './landing/BlackBox'
import { Breach } from './landing/Breach'
import { Layers } from './landing/Layers'
import { Lens } from './landing/Lens'
import { Reel } from './landing/Reel'
import { Answer } from './landing/Answer'
import { Proof } from './landing/Proof'
import { Roadmap } from './landing/Roadmap'
import { Finale } from './landing/Finale'
import { Whitepaper } from './whitepaper/Whitepaper'

const TITLES = {
  home: 'Open SIM: the SIM you can check',
  paper: 'How Open SIM works · Whitepaper',
}

/** Filters the whole site borrows: a rough ink stamp for stencil type. */
function Defs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <filter id="stamp" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="3" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.2 2.45" result="m" />
        <feComposite in="SourceGraphic" in2="m" operator="in" result="t" />
        <feDisplacementMap in="t" in2="n" scale="4" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  )
}

/**
 * Two pages. The landing page (/) is ten scroll chapters, from the stag to the dark finale; the
 * whitepaper (/how-it-works) carries the detail. Both end on the stag.
 */
export function App() {
  const path = usePath()
  const page = path === ROUTES.paper ? 'paper' : 'home'

  useLayoutEffect(() => { startScroll() }, [])

  useLayoutEffect(() => {
    document.title = TITLES[page]
    resetScroll()
    if (page === 'paper') introFinished()
    const id = requestAnimationFrame(() => {
      ScrollTrigger.refresh()
      if (location.hash) setTimeout(() => scrollTo(location.hash, -110), 200)
    })
    document.fonts.ready.then(() => ScrollTrigger.refresh())
    return () => cancelAnimationFrame(id)
  }, [page])

  return (
    <>
      <Defs />
      {page === 'home' && <Intro />}
      <Nav key={`nav-${page}`} page={page} />
      {page === 'home' ? (
        <main key="home">
          <Hero />
          <BlackBox />
          <Breach />
          <Layers />
          <Lens />
          <Reel />
          <Answer />
          <Proof />
          <Roadmap />
          <Finale />
        </main>
      ) : (
        <main key="paper">
          <Whitepaper />
        </main>
      )}
      <Footer />
      <div className="grain" aria-hidden="true" />
      <Cursor />
    </>
  )
}

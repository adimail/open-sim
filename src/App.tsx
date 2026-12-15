import { lazy, Suspense, useLayoutEffect } from 'react'
import { resetScroll, startScroll } from './lib/scroll'
import { ROUTES, usePath } from './lib/router'
import { introFinished } from './lib/intro'
import { Nav } from './components/Nav'
import { Cursor } from './components/Cursor'
import { Intro } from './components/Intro'
import { Footer } from './components/Footer'

// each page is its own download: the whitepaper never pulls in three.js or the ten chapters
const loadLanding = () => import('./landing/Landing')
const loadPaper = () => import('./whitepaper/Whitepaper')
const Landing = lazy(loadLanding)
const Whitepaper = lazy(loadPaper)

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
 * whitepaper (/how-it-works) carries the detail. Both end on the stag. Each page measures its own
 * scroll triggers once its code has loaded (usePageReady).
 */
export function App() {
  const path = usePath()
  const page = path === ROUTES.paper ? 'paper' : 'home'

  useLayoutEffect(() => { startScroll() }, [])

  useLayoutEffect(() => {
    document.title = TITLES[page]
    resetScroll()
    if (page === 'paper') introFinished()
    // once this page is up, fetch the other in the background, so following a link is instant
    const id = window.setTimeout(() => void (page === 'home' ? loadPaper() : loadLanding()), 6000)
    return () => clearTimeout(id)
  }, [page])

  return (
    <>
      <Defs />
      {page === 'home' && <Intro />}
      <Nav key={`nav-${page}`} page={page} />
      {/* the fallback keeps the footer below the fold while a page's code arrives */}
      <Suspense fallback={<main className="min-h-[100svh]" />}>
        {page === 'home' ? (
          <main key="home"><Landing /></main>
        ) : (
          <main key="paper"><Whitepaper /></main>
        )}
      </Suspense>
      <Footer />
      <div className="grain" aria-hidden="true" />
      <Cursor />
    </>
  )
}

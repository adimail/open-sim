import { useLayoutEffect } from 'react'
import { startScroll, ScrollTrigger } from './lib/scroll'
import { Nav } from './components/Nav'
import { Hero } from './sections/Hero'
import { Problem } from './sections/Problem'
import { Stack } from './sections/Stack'
import { System } from './sections/System'
import { Handshake } from './sections/Handshake'
import { Verdicts } from './sections/Verdicts'
import { Lifecycle } from './sections/Lifecycle'
import { Usage } from './sections/Usage'
import { Proof } from './sections/Proof'
import { Footer } from './sections/Footer'

/**
 * The page is one story: fog-white (the closed world) turning into ink-black line drawings
 * (the machine laid bare). Each section owns its own animation; App only starts the scroll engine.
 */
export function App() {
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = 'fog'
    startScroll()
    // fonts change line heights, so re-measure pinned sections once they're in
    document.fonts.ready.then(() => ScrollTrigger.refresh())
  }, [])

  return (
    <>
      <main>
        <Hero />
        <Problem />
        <Stack />
        <System />
        <Handshake />
        <Verdicts />
        <Lifecycle />
        <Usage />
        <Proof />
      </main>
      <Footer />
      <Nav />
    </>
  )
}

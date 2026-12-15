import { Hero } from './Hero'
import { BlackBox } from './BlackBox'
import { Breach } from './Breach'
import { Lens } from './Lens'
import { Reel } from './Reel'
import { Answer } from './Answer'
import { Proof } from './Proof'
import { Straight } from './Straight'
import { Roadmap } from './Roadmap'
import { Finale } from './Finale'
import { usePageReady } from '../lib/ready'

/** The landing page: ten scroll chapters, from the stag to the dark finale. Loaded on its own. */
export default function Landing() {
  usePageReady()
  return (
    <>
      <Hero />
      <BlackBox />
      <Breach />
      <Lens />
      <Reel />
      <Proof />
      <Straight />
      <Answer />
      <Roadmap />
      <Finale />
    </>
  )
}

import { Hero } from './Hero'
import { BlackBox } from './BlackBox'
import { Breach } from './Breach'
import { Layers } from './Layers'
import { Lens } from './Lens'
import { Reel } from './Reel'
import { Answer } from './Answer'
import { Proof } from './Proof'
import { Straight } from './Straight'
import { Roadmap } from './Roadmap'
import { Finale } from './Finale'
import { usePageReady } from '../lib/ready'

/** The landing page: eleven scroll chapters, from the stag to the dark finale. Loaded on its own. */
export default function Landing() {
  usePageReady()
  return (
    <>
      <Hero />
      <BlackBox />
      <Breach />
      <Layers />
      <Lens />
      <Reel />
      <Answer />
      <Proof />
      <Straight />
      <Roadmap />
      <Finale />
    </>
  )
}

import { useLayoutEffect } from 'react'
import { ScrollTrigger, scrollTo } from './scroll'

/** Fired on window once a page has mounted; anything that needs the page's elements waits for it. */
export const PAGE_READY = 'page:ready'
let ready = false
/** Whether a page has already announced itself (for listeners that arrive late). */
export const isPageReady = () => ready

/**
 * Run by each page once its code has loaded and it has mounted: measure every scroll trigger
 * against the real layout (again once the fonts settle it), announce it, then go to the #hash.
 */
export function usePageReady() {
  useLayoutEffect(() => {
    let t = 0
    const id = requestAnimationFrame(() => {
      ready = true
      window.dispatchEvent(new Event(PAGE_READY))
      ScrollTrigger.refresh()
      if (location.hash) t = window.setTimeout(() => scrollTo(location.hash, -110), 200)
    })
    document.fonts.ready.then(() => ScrollTrigger.refresh())
    return () => { cancelAnimationFrame(id); clearTimeout(t) }
  }, [])
}

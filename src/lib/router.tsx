// Two pages, no router library: the path decides which page renders.
import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { stripBase, withBase } from './paths'

export const ROUTES = { home: '/', paper: '/how-it-works' } as const

const EVENT = 'opensim:navigate'

/** Go to a site path ("/how-it-works#sim"); the base is added here. */
export function navigate(to: string) {
  const url = withBase(to)
  if (url === location.pathname + location.hash) return
  history.pushState(null, '', url)
  window.dispatchEvent(new Event(EVENT))
}

export function usePath() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const on = () => setPath(location.pathname)
    window.addEventListener('popstate', on)
    window.addEventListener(EVENT, on)
    return () => { window.removeEventListener('popstate', on); window.removeEventListener(EVENT, on) }
  }, [])
  return stripBase(path)
}

/** An in-site link: plain clicks change the page without a reload; modified clicks behave as usual. */
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to)
  }
  return <a href={withBase(to)} onClick={click} {...rest} />
}

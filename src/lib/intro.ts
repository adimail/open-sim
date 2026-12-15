// The intro curtain announces when it lifts, so the hero can start its own entrance on cue.
let done = false
const waiters = new Set<() => void>()

export function introFinished() {
  done = true
  waiters.forEach(f => f())
  waiters.clear()
}

export function onIntro(f: () => void) {
  if (done) { f(); return () => {} }
  waiters.add(f)
  return () => { waiters.delete(f) }
}

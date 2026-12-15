import { useMemo, type CSSProperties } from 'react'
import { seeded } from '../lib/noise'

/**
 * A photo cut into horizontal strips. Each strip has its own offset (--o); the parent scales them
 * all at once with a single CSS variable, --g, so a scroll scrub can tear the image apart and
 * put it back without touching React.
 */
export function Slices({ src, n = 14, seed = 3, spread = 420, className = '', style, alt = '' }: {
  src: string; n?: number; seed?: number; spread?: number; className?: string; style?: CSSProperties; alt?: string
}) {
  const strips = useMemo(() => {
    const r = seeded(seed)
    // uneven strip heights read as a broken signal, not a venetian blind
    const hs = Array.from({ length: n }, () => 0.4 + r() * 1.6)
    const sum = hs.reduce((a, b) => a + b, 0)
    let top = 0
    return hs.map(hh => {
      const h = (hh / sum) * 100
      const s = { top, h, o: (r() - 0.5) * 2 * spread * (r() < 0.35 ? 1 : 0.25) }
      top += h
      return s
    })
  }, [n, seed, spread])
  return (
    <div className={`slices ${className}`} style={style} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      {strips.map((s, i) => (
        <div key={i} className="slice" style={{
          top: `${s.top}%`, height: `calc(${s.h}% + 1px)`, backgroundImage: `url(${src})`,
          backgroundSize: `100% ${(100 / s.h) * 100}%`, backgroundPosition: `0 ${s.h >= 100 ? 0 : (s.top / (100 - s.h)) * 100}%`,
          ['--o' as string]: s.o.toFixed(1),
        }} />
      ))}
    </div>
  )
}

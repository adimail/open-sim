/**
 * Letters roll up on hover, one after another, while a copy rolls in from below.
 * Pure CSS, driven by the nearest `.group` ancestor, so the link or button needs `group`.
 */
export function RollText({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`inline-block ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="roll">
        {Array.from(text).map((c, i) => (
          <span key={i} className="roll-char" data-c={c} style={{ ['--i' as string]: i }}>{c}</span>
        ))}
      </span>
    </span>
  )
}

import { useEffect, useRef } from 'react'

/** A real-size 128×64 monochrome screen, scaled up with hard pixels: what the SSD1306 on the chip shows. */
export function Oled({ lines, tone = 'ok', className }: {
  lines: readonly string[]; tone?: 'ok' | 'bad' | 'warn' | 'plain'; className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d', { willReadFrequently: true })
    if (!c || !g) return
    g.imageSmoothingEnabled = false
    g.fillStyle = '#000'
    g.fillRect(0, 0, 128, 64)
    g.fillStyle = '#fff'
    g.font = 'bold 13px "IBM Plex Mono", monospace'
    g.textBaseline = 'top'
    // Top bar, like the firmware's header line.
    g.fillRect(0, 0, 128, 11)
    g.fillStyle = '#000'
    g.font = 'bold 8px "IBM Plex Mono", monospace'
    g.fillText('OPEN SIM', 3, 2)
    g.fillText(tone === 'ok' ? '+' : tone === 'plain' ? '·' : '!', 120, 2)
    g.fillStyle = '#fff'
    g.font = 'bold 13px "IBM Plex Mono", monospace'
    lines.forEach((l, i) => g.fillText(l.slice(0, 14), 3, 20 + i * 18))
    // Threshold to 1-bit so it reads like a real OLED, not antialiased text.
    const img = g.getImageData(0, 0, 128, 64)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = img.data[i] > 110 ? 255 : 0
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    }
    g.putImageData(img, 0, 0)
  }, [lines, tone])
  return (
    <div className={`oled oled-${tone} ${className ?? ''}`}>
      <canvas ref={ref} width={128} height={64} />
    </div>
  )
}

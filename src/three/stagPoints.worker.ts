// Off the main thread: fetch the poster, read its pixels, and build the hero's points, so the page
// (and the cursor) never stalls while ~80k points are laid out.
import { buildPoints, IH, IW } from './stagPoints'

self.onmessage = async (e: MessageEvent<{ src: string; max: number }>) => {
  try {
    const blob = await (await fetch(e.data.src)).blob()
    const bmp = await createImageBitmap(blob)
    const c = new OffscreenCanvas(IW, IH)
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(bmp, 0, 0, IW, IH)
    bmp.close()
    const p = buildPoints(g.getImageData(0, 0, IW, IH).data, e.data.max)
    ;(self as unknown as Worker).postMessage(p, [p.pos.buffer, p.tone.buffer, p.sim.buffer, p.rnd.buffer])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ error: String(err) })
  }
}

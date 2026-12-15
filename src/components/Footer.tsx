import { useEffect, useRef } from "react";
import { CREDITS, IMAGE_CREDITS, REPO, WP_TOC } from "../lib/content";
import { Link, ROUTES } from "../lib/router";
import { reducedMotion, ScrollTrigger } from "../lib/scroll";
import { loadImage } from "../lib/noise";
import { RollText } from "./RollText";
import { asset } from "../lib/paths";

const RAMP = [
  [166, 255, 77],
  [220, 255, 58],
  [255, 122, 42],
  [210, 47, 176],
  [78, 43, 208],
];
const pixel = ([r, g, b]: number[]) => (255 << 24) | (b << 16) | (g << 8) | r;

/**
 * The mascot. The stag mark, drawn in a few thousand points of thermal colour on ink: it gathers
 * out of dust as the footer arrives, and scatters from the cursor before springing back.
 */
function Stag() {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = wrap.current!,
      c = cv.current!;
    const g = c.getContext("2d")!;
    type P = {
      tx: number;
      ty: number;
      sx: number;
      sy: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      c: number;
    };
    let parts: P[] = [],
      img: ImageData | null = null,
      buf: Uint32Array | null = null;
    let w = 0,
      h = 0,
      dpr = 1,
      raf = 0,
      on = false,
      prog = reducedMotion ? 1 : 0,
      stale = true;
    let mark: HTMLImageElement | null = null;
    const mouse = { x: -9999, y: -9999 };

    const build = () => {
      if (!mark) return;
      stale = false;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth;
      h = el.clientHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      const o = document.createElement("canvas");
      o.width = w;
      o.height = h;
      const og = o.getContext("2d", { willReadFrequently: true })!;
      const s = Math.min(w, h) * 0.98;
      og.drawImage(mark, (w - s) / 2, (h - s) / 2, s, s);
      const d = og.getImageData(0, 0, w, h).data;
      const gap = Math.max(3, Math.round(s / 190));
      parts = [];
      for (let y = 0; y < h; y += gap)
        for (let x = 0; x < w; x += gap) {
          if (d[(y * w + x) * 4 + 3] < 128) continue;
          // colour by height: antlers burn violet, legs stay acid, dithered at the seams
          const v = Math.min(
            0.999,
            Math.max(0, 1 - y / h + (Math.random() - 0.5) * 0.25),
          );
          const k = Math.min(
            RAMP.length - 1,
            Math.floor(v * RAMP.length * 1.15),
          );
          const a = Math.random() * Math.PI * 2,
            dist = 0.3 + Math.random() * 0.9;
          const sx = x + Math.cos(a) * w * dist,
            sy = y + Math.sin(a) * h * dist;
          parts.push({
            tx: x,
            ty: y,
            sx,
            sy,
            x: sx,
            y: sy,
            vx: 0,
            vy: 0,
            r: Math.random(),
            c: pixel(RAMP[k]),
          });
        }
      img = g.createImageData(c.width, c.height);
      buf = new Uint32Array(img.data.buffer);
    };

    const tick = () => {
      raf = 0;
      if (!on) return;
      if (stale) build();
      if (!img || !buf) return;
      buf.fill(0);
      const W = c.width,
        H = c.height,
        t = performance.now() / 1000;
      const size = Math.max(1, Math.round(1.8 * dpr));
      for (const p of parts) {
        const k = Math.min(1, Math.max(0, prog * 1.5 - p.r * 0.5));
        const e = 1 - Math.pow(1 - k, 3);
        const hx = p.sx + (p.tx - p.sx) * e;
        const hy =
          p.sy + (p.ty - p.sy) * e + Math.sin(t * 1.3 + p.tx * 0.03) * 1.2 * e;
        const dx = p.x - mouse.x,
          dy = p.y - mouse.y,
          d2 = dx * dx + dy * dy,
          R = 90;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1,
            f = (1 - d / R) * 6;
          p.vx += (dx / d) * f;
          p.vy += (dy / d) * f;
        }
        p.vx += (hx - p.x) * 0.07;
        p.vy += (hy - p.y) * 0.07;
        p.vx *= 0.8;
        p.vy *= 0.8;
        p.x += p.vx;
        p.y += p.vy;
        const px = (p.x * dpr) | 0,
          py = (p.y * dpr) | 0;
        if (px < 0 || py < 0 || px + size > W || py + size > H) continue;
        for (let yy = 0; yy < size; yy++) {
          const row = (py + yy) * W + px;
          for (let xx = 0; xx < size; xx++) buf[row + xx] = p.c;
        }
      }
      g.putImageData(img, 0, 0);
      raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (on && !raf) raf = requestAnimationFrame(tick);
    };
    const st = ScrollTrigger.create({
      trigger: el,
      start: "top 95%",
      end: "center 55%",
      onUpdate: (s) => {
        if (!reducedMotion) prog = s.progress;
      },
    });
    // built only when the footer is about to be seen, never at load
    const io = new IntersectionObserver(
      ([e]) => {
        on = e.isIntersecting;
        kick();
      },
      { rootMargin: "50% 0px" },
    );
    io.observe(el);
    // fingers scroll, they don't hover: a touch would leave the effect stuck where it landed
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = c.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    };
    const leave = () => {
      mouse.x = mouse.y = -9999;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    const ro = new ResizeObserver(() => {
      stale = true;
      kick();
    });
    ro.observe(el);
    loadImage(asset("img/stag-mark.png")).then((im) => {
      mark = im;
      stale = true;
      kick();
    });
    return () => {
      cancelAnimationFrame(raf);
      st.kill();
      io.disconnect();
      ro.disconnect();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);
  return (
    <div ref={wrap} className="relative w-full h-full min-h-[340px]">
      <canvas
        ref={cv}
        className="absolute inset-0 w-full h-full"
        aria-label="The Open SIM stag"
        role="img"
      />
    </div>
  );
}

export function Footer() {
  const learn = WP_TOC.filter((t) =>
    ["sim", "handshake", "lifecycle", "fit", "limits", "try"].includes(t.id),
  );
  return (
    <footer className="relative bg-ink text-bone overflow-hidden grit">
      <div className="px-[var(--pad)] pt-[10svh] grid lg:grid-cols-[1.1fr_1fr] gap-12">
        <div className="relative h-[min(72svh,720px)]">
          <Stag />
          <span className="coord absolute left-0 top-0 text-bone/50">
            MASCOT · THE STAG
          </span>
          <span className="coord absolute left-0 bottom-0 text-bone/50">
            KEEPER OF KEYS · NEVER FOOLED
          </span>
        </div>

        <div className="flex flex-col justify-between gap-12 pb-[4svh]">
          <div>
            <p className="aside-l">The stag checks before it trusts.</p>
            <p className="mono text-[12.5px] leading-[1.7] text-bone/70 mt-4 max-w-[46ch]">
              Open SIM: a SIM whose code, key handling and chip design are all
              public. Made for the CrossBar Dabao Open Hardware Hackathon.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-8">
            <div className="flex flex-col gap-2">
              <span className="label text-acid mb-2">Site</span>
              <Link to={ROUTES.home} className="label group">
                <RollText text="Story" />
              </Link>
              <Link to={ROUTES.paper} className="label group">
                <RollText text="Whitepaper" />
              </Link>
              <a
                href={REPO}
                target="_blank"
                rel="noreferrer"
                className="label group"
              >
                <RollText text="GitHub ↗" />
              </a>
            </div>
            <div className="flex flex-col gap-2">
              <span className="label text-acid mb-2">Learn</span>
              {learn.map((t) => (
                <Link
                  key={t.id}
                  to={`${ROUTES.paper}#${t.id}`}
                  className="label group text-bone/80"
                >
                  <RollText text={t.t} />
                </Link>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <span className="label text-acid mb-2">Built on</span>
              {CREDITS.filter((c) => c[2]).map((c) => (
                <a
                  key={c[0]}
                  href={c[2]}
                  target="_blank"
                  rel="noreferrer"
                  className="label group text-bone/80"
                >
                  <RollText text={c[0]} />
                </a>
              ))}
            </div>
          </div>

          <details className="group/cr">
            <summary className="label text-bone/50 cursor-pointer list-none">
              [+] Image credits
            </summary>
            <ul className="mt-3 grid gap-1">
              {IMAGE_CREDITS.map(([t, a, l]) => (
                <li key={t} className="mono text-[10.5px] text-bone/55">
                  {t} · {a} · {l} · via Wikimedia Commons
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>

      <div className="px-[var(--pad)] mt-[6svh] flex justify-between label text-bone/50 border-t border-bone/15 pt-4">
        <span>© 2026 Open SIM</span>
      </div>
      <div
        className="loud loud-xxl text-bone whitespace-nowrap leading-[0.78] mt-[2svh] mb-[-0.1em] pl-[calc(var(--pad)-0.05em)] select-none"
        aria-hidden="true"
      >
        OPEN SIM
      </div>
    </footer>
  );
}

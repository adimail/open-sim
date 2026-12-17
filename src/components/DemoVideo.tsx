import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { gsap, lockScroll, reducedMotion } from "../lib/scroll";
import { asset } from "../lib/paths";

const COLS = 16;

/** The hero's button: opens the demo video over the whole screen. */
export function DemoButton({ className = "" }: { className?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [from, setFrom] = useState<DOMRect | null>(null);

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setFrom(btn.current?.getBoundingClientRect() ?? null)}
        className={`group inline-flex items-center gap-3 bg-ink text-bone pl-2 pr-4 py-2 label text-[12px] md:text-[13px] tracking-[0.08em] transition-colors duration-200 hover:bg-acid hover:text-ink ${className}`}
      >
        <span className="w-7 h-7 grid place-items-center bg-bone text-ink group-hover:bg-ink group-hover:text-acid transition-colors duration-200">
          <PlayIcon />
        </span>
        Watch the demo · 0:54
      </button>
      {from && <DemoModal from={from} onClose={() => setFrom(null)} />}
    </>
  );
}

function PlayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3 1.2 L12.5 7 L3 12.8 Z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="2" y="1" width="3.5" height="12" fill="currentColor" />
      <rect x="8.5" y="1" width="3.5" height="12" fill="currentColor" />
    </svg>
  );
}

/**
 * Full-screen player. Opening is loud: thermal tiles burst out of the button, fall away, and the
 * picture switches on like a CRT. Once it is open nothing moves but the video.
 */
function DemoModal({ from, onClose }: { from: DOMRect; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const closing = useRef(false);

  const rows = Math.max(4, Math.round((COLS * innerHeight) / innerWidth));
  const cellW = innerWidth / COLS,
    cellH = innerHeight / rows;
  // where the button sits, as [x, y] fractions of the grid (GSAP's grid stagger wants ratios)
  const origin: [number, number] = [
    Math.min(1, Math.max(0, (from.left + from.width / 2) / innerWidth)),
    Math.min(1, Math.max(0, (from.top + from.height / 2) / innerHeight)),
  ];

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => setPlaying(false));
    else v.pause();
  };

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    video.current?.pause();
    gsap.to(root.current, { opacity: 0, duration: 0.3, ease: "power2.out", onComplete: onClose });
  };

  useEffect(() => {
    lockScroll(true);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === " ") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      lockScroll(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const start = () => void video.current?.play().catch(() => setPlaying(false));
    if (reducedMotion) {
      start();
      return;
    }
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ onComplete: start });
      tl.set(".dm-ui", { opacity: 0 })
        .set(screen.current, { scaleX: 0, scaleY: 0.006, filter: "brightness(4) saturate(0)" })
        // the burst: tiles fly out of the button and cover the screen
        .from(".dm-tile", {
          scale: 0,
          rotation: () => gsap.utils.random(-120, 120),
          x: (i) => (from.left + from.width / 2 - ((i % COLS) + 0.5) * cellW) * 0.6,
          y: (i) => (from.top + from.height / 2 - (Math.floor(i / COLS) + 0.5) * cellH) * 0.6,
          duration: 0.55,
          ease: "expo.out",
          stagger: { grid: [rows, COLS], from: origin, amount: 0.38 },
        })
        // a hard cut to ink under the tiles, then they fall away from the centre out
        .set(".dm-ink", { opacity: 1 })
        .to(".dm-tile", {
          scale: 0,
          rotation: () => gsap.utils.random(-90, 90),
          y: () => gsap.utils.random(40, 160),
          duration: 0.45,
          ease: "power3.in",
          stagger: { grid: [rows, COLS], from: "center", amount: 0.3 },
        }, ">-0.02")
        // the picture switches on: a line, then the frame, then the colour
        .to(screen.current, { scaleX: 1, duration: 0.22, ease: "expo.out" }, ">-0.25")
        .to(screen.current, { scaleY: 1, duration: 0.42, ease: "expo.out" })
        .to(screen.current, { filter: "brightness(1) saturate(1)", duration: 0.5, ease: "power2.out" }, "<0.05")
        .to(".dm-ui", { opacity: 1, duration: 0.3 }, "<0.2")
        .set(screen.current, { clearProps: "transform,filter" })
        .set(".dm-tiles", { display: "none" });
    }, root);
    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div ref={root} className="fixed inset-0 z-[200]" role="dialog" aria-modal="true" aria-label="Open SIM demo video">
      <div className="dm-ink absolute inset-0 bg-ink" style={{ opacity: reducedMotion ? 1 : 0 }} onClick={close} />

      <div ref={screen} className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <video
          ref={video}
          className="max-w-full max-h-full w-full h-full object-contain pointer-events-auto cursor-pointer"
          src={asset("video/open-sim-launch.mp4")}
          poster={asset("video/open-sim-launch-poster.jpg")}
          preload="auto"
          playsInline
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      </div>

      {!reducedMotion && (
        <div className="dm-tiles absolute inset-0 pointer-events-none" aria-hidden="true">
          {Array.from({ length: rows * COLS }, (_, i) => {
            const c = i % COLS,
              r = Math.floor(i / COLS);
            return (
              <div
                key={i}
                className="dm-tile absolute"
                style={{
                  left: c * cellW,
                  top: r * cellH,
                  width: cellW + 1,
                  height: cellH + 1,
                  background: "var(--thermal)",
                  backgroundSize: `${innerWidth}px ${innerHeight}px`,
                  backgroundPosition: `${-c * cellW}px ${-r * cellH}px`,
                }}
              />
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : "Play"}
        className="dm-ui absolute left-[var(--pad)] bottom-[var(--pad)] w-12 h-12 grid place-items-center bg-bone text-ink transition-colors duration-200 hover:bg-acid"
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button
        type="button"
        onClick={close}
        aria-label="Close the video"
        className="dm-ui absolute right-[var(--pad)] top-[var(--pad)] w-12 h-12 grid place-items-center bg-bone text-ink transition-colors duration-200 hover:bg-acid"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
    </div>,
    document.body,
  );
}

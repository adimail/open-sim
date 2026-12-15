import { useEffect, useLayoutEffect, useRef } from "react";
import { gsap, reducedMotion, ScrollTrigger, SCRUB } from "../lib/scroll";
import { onIntro } from "../lib/intro";
import { StagField } from "../three/StagField";
import { Thermal } from "../components/Thermal";
import { Chars, Lines, Scramble } from "../components/Type";

/**
 * The poster's squares, where the poster puts them: left, top and width as fractions of the
 * stag's box (691 × 919 image pixels), plus a depth that sets how far each flies on scroll.
 */
const SQUARES: {
  x: number;
  y: number;
  s: number;
  d: number;
  hot: [number, number];
  heat: number;
}[] = [
  { x: 268, y: 82, s: 34, d: 0.9, hot: [0.1, 0.9], heat: 0.8 },
  { x: 462, y: 95, s: 68, d: 0.5, hot: [0.95, 0.1], heat: 0.55 },
  { x: 577, y: 262, s: 37, d: 1.2, hot: [0.1, 0.9], heat: 1.0 },
  { x: 255, y: 353, s: 40, d: 0.7, hot: [0.95, 0.95], heat: 0.9 },
  { x: 84, y: 522, s: 68, d: 1.4, hot: [1.0, 1.0], heat: 0.6 },
  { x: 465, y: 570, s: 96, d: 0.35, hot: [0.0, 0.9], heat: 1.1 },
  { x: 320, y: 658, s: 52, d: 0.6, hot: [0.5, 0.5], heat: 0.35 },
  { x: 592, y: 748, s: 50, d: 1.1, hot: [0.0, 0.0], heat: 0.4 },
  { x: 165, y: 783, s: 64, d: 1.6, hot: [1.0, 0.0], heat: 0.7 },
  { x: 468, y: 850, s: 30, d: 0.8, hot: [0.5, 1.0], heat: 1.2 },
];
/** Hairlines between squares, as in the poster. 'eye' is the stag's eye. */
const EDGES: [number, number | "eye"][] = [
  [1, 6],
  [0, 6],
  [3, 6],
  [1, "eye"],
  [5, 6],
  [3, "eye"],
];
const EYE = [427 / 691, 404 / 919];

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const build = useRef(reducedMotion ? 1 : 0);
  const sq = useRef<(HTMLDivElement | null)[]>([]);
  const lines = useRef<(SVGLineElement | null)[]>([]);
  const stage = useRef<HTMLDivElement>(null);

  // squares lean toward the cursor by depth, and the hairlines follow whatever the squares do.
  // Each frame measures everything first and writes after, so the browser lays out once, not per
  // square; the lines trail the squares by one frame, which nobody can see. Sleeps off screen.
  useEffect(() => {
    let raf = 0,
      on = true;
    const m = { x: 0, y: 0, tx: 0, ty: 0 };
    // fingers scroll, they don't hover: a touch would leave the effect stuck where it landed
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      m.tx = e.clientX / innerWidth - 0.5;
      m.ty = e.clientY / innerHeight - 0.5;
    };
    window.addEventListener("pointermove", move, { passive: true });
    const tick = () => {
      raf = 0;
      if (!on) return;
      m.x += (m.tx - m.x) * 0.06;
      m.y += (m.ty - m.y) * 0.06;
      const st = stage.current?.getBoundingClientRect();
      if (st && box.current) {
        // read
        const b = box.current.getBoundingClientRect();
        const sqc = sq.current.map((el) => {
          const r = (
            el?.firstElementChild as HTMLElement | null
          )?.getBoundingClientRect();
          return r
            ? [r.left + r.width / 2 - st.left, r.top + r.height / 2 - st.top]
            : [0, 0];
        });
        const centre = (i: number | "eye") =>
          i === "eye"
            ? [
                b.left + EYE[0] * b.width - st.left,
                b.top + EYE[1] * b.height - st.top,
              ]
            : sqc[i];
        // write
        sq.current.forEach((el, i) => {
          const inner = el?.firstElementChild as HTMLElement | null;
          if (inner)
            inner.style.transform = `translate3d(${m.x * SQUARES[i].d * -46}px, ${m.y * SQUARES[i].d * -46}px, 0)`;
        });
        EDGES.forEach(([a, c], k) => {
          const l = lines.current[k];
          if (!l) return;
          const [x1, y1] = centre(a),
            [x2, y2] = centre(c);
          l.setAttribute("x1", x1.toFixed(1));
          l.setAttribute("y1", y1.toFixed(1));
          l.setAttribute("x2", x2.toFixed(1));
          l.setAttribute("y2", y2.toFixed(1));
        });
      }
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      if (on && !raf) raf = requestAnimationFrame(tick);
    });
    if (stage.current) io.observe(stage.current);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", move);
    };
  }, []);

  useLayoutEffect(() => {
    const st = ScrollTrigger.create({
      trigger: root.current,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (s) => {
        progress.current = s.progress;
      },
    });
    const ctx = gsap.context(() => {
      // entrance, once the curtain lifts
      const intro = gsap.timeline({ paused: true });
      if (!reducedMotion) {
        intro
          .to(build, { current: 1, duration: 3.2, ease: "power3.out" }, 0)
          .from(
            ".hero-sq",
            {
              scale: 0,
              immediateRender: true,
              duration: 1.1,
              ease: "expo.out",
              stagger: { each: 0.07, from: "random" },
            },
            0.9,
          )
          .from(".hero-line", { opacity: 0, duration: 1.2, stagger: 0.1 }, 1.6)
          .from(
            ".hero-word .ch",
            { yPercent: 110, duration: 1.2, ease: "expo.out", stagger: 0.045 },
            0.5,
          )
          .from(".hero-fade", { opacity: 0, duration: 1, stagger: 0.1 }, 1.4);
      }
      const off = onIntro(() => intro.play());

      if (!reducedMotion) {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: "bottom bottom",
            scrub: SCRUB,
          },
        });
        // squares scatter outward by depth, each its own way
        sq.current.forEach((el, i) => {
          const s = SQUARES[i],
            dx = (s.x + s.s / 2) / 691 - 0.5,
            dy = (s.y + s.s / 2) / 919 - 0.5;
          tl.to(
            el,
            {
              x: dx * s.d * innerWidth * 1.4,
              y: dy * s.d * innerHeight * 1.6 - s.d * 260,
              scale: 1 + s.d * 1.4,
              rotation: (dx > 0 ? 1 : -1) * s.d * 18,
              ease: "power2.in",
              duration: 0.34,
            },
            0,
          );
        });
        tl.to(sq.current, { opacity: 0, duration: 0.08, stagger: 0.01 }, 0.26)
          // to the centre while it breaks up, so the burst and the card both happen mid-screen
          .to(
            box.current,
            { left: "50%", duration: 0.22, ease: "power2.inOut" },
            0.1,
          )
          .to(".hero-lines", { opacity: 0, duration: 0.12 }, 0.08)
          // these share targets with the entrance, so they name their start and wait to render
          .fromTo(
            ".hero-word .ch",
            { yPercent: 0, xPercent: 0, rotation: 0, opacity: 1 },
            {
              yPercent: () => -60 - Math.random() * 200,
              xPercent: () => (Math.random() - 0.5) * 120,
              rotation: () => (Math.random() - 0.5) * 50,
              opacity: 0,
              ease: "power2.in",
              duration: 0.26,
              stagger: { each: 0.012, from: "random" },
              immediateRender: false,
            },
            0.04,
          )
          .to(".hero-top", { x: -80, opacity: 0, duration: 0.14 }, 0.06)
          .to(".hero-corner", { x: 80, opacity: 0, duration: 0.14 }, 0.06)
          .fromTo(
            ".hero-label",
            { opacity: 1 },
            {
              opacity: 0,
              duration: 0.1,
              stagger: 0.02,
              immediateRender: false,
            },
            0.12,
          )
          .fromTo(
            ".hero-cue",
            { opacity: 1 },
            { opacity: 0, duration: 0.05, immediateRender: false },
            0.001,
          )
          // the card is formed: its caption rises
          .from(
            ".hero-claim .mask-inner",
            {
              yPercent: 110,
              duration: 0.12,
              stagger: 0.025,
              ease: "power3.out",
            },
            0.8,
          )
          .from(".hero-claim-aside", { opacity: 0, y: 20, duration: 0.1 }, 0.9)
          .to({}, { duration: 0.02 }, 0.98);
      }
      return off;
    }, root);
    return () => {
      st.kill();
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={root}
      id="top"
      className="relative"
      style={{ height: reducedMotion ? "100svh" : "380svh" }}
    >
      <div ref={stage} className="sticky top-0 h-[100svh] overflow-hidden">
        <StagField progress={progress} box={box} build={build} />

        {/* the stag's box: right of centre on wide screens */}
        {/* the SIM it becomes is 0.84 × this height wide: at 102vw it fits a phone with a margin */}
        <div
          ref={box}
          className="absolute top-1/2 -translate-y-1/2 h-[min(92svh,102vw)] aspect-[691/919] left-1/2 -translate-x-1/2 md:left-[58%] pointer-events-none"
        >
          {SQUARES.map((s, i) => (
            <div
              key={i}
              ref={(el) => {
                sq.current[i] = el;
              }}
              className="absolute will-change-transform"
              style={{
                left: `${(s.x / 691) * 100}%`,
                top: `${(s.y / 919) * 100}%`,
                width: `${(s.s / 691) * 100}%`,
                aspectRatio: "1",
              }}
            >
              <div className="w-full h-full">
                <Thermal
                  className="hero-sq relative w-full h-full"
                  hot={s.hot}
                  heat={s.heat}
                  seed={i + 1}
                />
              </div>
            </div>
          ))}
        </div>

        <svg
          className="hero-lines absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {EDGES.map((_, k) => (
            <line
              key={k}
              ref={(el) => {
                lines.current[k] = el;
              }}
              className="hero-line"
              stroke="rgba(242,241,238,0.75)"
              strokeWidth="0.8"
            />
          ))}
        </svg>

        {/* poster copy, top left */}
        <div className="hero-top absolute left-[var(--pad)] top-[28svh] md:top-[30svh] z-10">
          <h1 className="label text-[13px] md:text-[15px] leading-[1.5] tracking-[0.06em]">
            <Scramble text="THE SIM," delay={1.2} />
            <br />
            <Scramble text="REIMAGINED." delay={1.35} />
          </h1>
          <p className="hero-fade body-m mt-6 max-w-[34ch] hidden md:block">
            Open SIM runs a SIM's whole job on a chip whose design is public.
            Open code, open key handling, nothing sealed.
          </p>
        </div>

        <div className="hero-corner absolute right-[var(--pad)] bottom-[13svh] md:bottom-[6svh] z-10 label text-[13px] md:text-[15px] tracking-[0.06em]">
          <Scramble text="OPEN SIM × YOUR NETWORK" delay={1.6} />
        </div>

        {/* the giant word along the bottom edge, cropped by the screen */}
        <div
          className="hero-word absolute left-[calc(var(--pad)-0.06em)] bottom-[-0.14em] z-0 loud loud-xxl text-ink leading-[0.8] select-none pointer-events-none overflow-hidden"
          aria-hidden="true"
        >
          <Chars text="OPEN" />
        </div>

        {/* when the card forms */}
        <div className="absolute inset-x-0 bottom-[9svh] md:bottom-[11svh] px-[var(--pad)] flex flex-col items-center text-center pointer-events-none">
          <p className="hero-claim loud loud-m loud-narrow max-w-[22ch]">
            <Lines
              lines={[
                "Every connected device",
                "trusts a chip",
                "nobody can inspect.",
              ]}
            />
          </p>
          <p className="hero-claim-aside aside-m mt-4">Until now.</p>
        </div>
      </div>
    </section>
  );
}

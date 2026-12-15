import { useEffect, useLayoutEffect, useRef } from "react";
import { gsap, reducedMotion, ScrollTrigger, SCRUB } from "../lib/scroll";
import { Thermal } from "../components/Thermal";
import { isTouch } from "../lib/noise";
import { asset } from "../lib/paths";

const CODE = `fn authenticate(rand, autn) -> Reply {
  let ak  = f5(K, rand);          // unmask
  let sqn = autn.sqn ^ ak;
  if f1(K, sqn, rand, amf) != autn.mac {
      return Reply::FakeNetwork;  // 98 62
  }
  if sqn <= self.sqn_hi {
      return Reply::Replay;       // DC AUTS
  }
  self.sqn_hi = sqn;
  Reply::Ok(f2(K, rand))          // DB 08 RES
}`;

/** Notes pinned to the inside of the chip, each at a spot on the die. */
const PINS = [
  { x: 14, y: 22, t: "SIM-VAULT", d: "The key lives in its own Xous process" },
  { x: 62, y: 16, t: "AES-128", d: "Milenage on the hardware engine" },
  { x: 74, y: 58, t: "TRNG", d: "Keys born from real randomness" },
  { x: 22, y: 70, t: "RTL", d: "The chip design, published" },
  { x: 46, y: 44, t: "K", d: "128-bit secret. Never leaves in the clear" },
];

/**
 * Chapter 5, the one you touch. A sealed black chip covers the screen; the cursor is an x-ray
 * lens (with two echoes trailing behind it) that shows the open chip underneath. Scrolling on
 * widens the lens until the seal is gone.
 */
export function Lens() {
  const root = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const seal = useRef<HTMLDivElement>(null);
  const open = useRef(0);

  useEffect(() => {
    const el = root.current!;
    let raf = 0,
      on = false,
      hover = false;
    const lens = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    const tgt = { x: 0, y: 0 };
    // last values written, so a still lens writes nothing
    let lastPos = "",
      lastR = -1,
      lastText = "";
    const place = () => {
      const r = el.getBoundingClientRect();
      tgt.x = r.width * 0.62;
      tgt.y = innerHeight * 0.5;
      lens.forEach((l) => {
        l.x = tgt.x;
        l.y = tgt.y;
      });
    };
    place();
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tgt.x = e.clientX - r.left;
      tgt.y = e.clientY - Math.max(0, r.top);
      hover = true;
    };
    const tick = (now: number) => {
      raf = 0;
      if (!on) return;
      // without a cursor, the lens wanders on its own
      if (!hover || isTouch) {
        const t = now / 1000;
        tgt.x = el.clientWidth * (0.5 + Math.sin(t * 0.43) * 0.3);
        tgt.y = innerHeight * (0.5 + Math.sin(t * 0.71 + 1) * 0.25);
      }
      lens[0].x += (tgt.x - lens[0].x) * 0.2;
      lens[0].y += (tgt.y - lens[0].y) * 0.2;
      lens[1].x += (lens[0].x - lens[1].x) * 0.09;
      lens[1].y += (lens[0].y - lens[1].y) * 0.09;
      lens[2].x += (lens[1].x - lens[2].x) * 0.07;
      lens[2].y += (lens[1].y - lens[2].y) * 0.07;
      const base = Math.min(innerWidth, innerHeight);
      const r0 =
        base * 0.2 + open.current * Math.hypot(innerWidth, innerHeight) * 1.1;
      // the variables go on the seal, the one element that reads them: set on the section, they
      // would restyle everything inside it every frame
      const s = seal.current?.style;
      const pos = lens
        .map((l) => `${l.x.toFixed(1)}px ${l.y.toFixed(1)}px`)
        .join("|");
      const r = Math.round(r0 * 2) / 2;
      if (s && (pos !== lastPos || r !== lastR)) {
        const [p0, p1, p2] = pos.split("|");
        s.setProperty("--l0", p0);
        s.setProperty("--l1", p1);
        s.setProperty("--l2", p2);
        s.setProperty("--r0", `${r}px`);
        s.setProperty("--r1", `${base * 0.09 * (1 - open.current)}px`);
        s.setProperty("--r2", `${base * 0.05 * (1 - open.current)}px`);
        if (ring.current) {
          ring.current.style.transform = `translate3d(${lens[0].x}px, ${lens[0].y}px, 0) translate(-50%, -50%)`;
          if (r !== lastR) {
            ring.current.style.width = ring.current.style.height = `${r * 2}px`;
            ring.current.style.opacity = String(
              1 - Math.min(1, open.current * 4),
            );
          }
        }
        lastPos = pos;
        lastR = r;
      }
      const text = `X ${String(Math.round(lens[0].x)).padStart(4, "0")} · Y ${String(Math.round(lens[0].y)).padStart(4, "0")} · MAG 40×`;
      if (readout.current && text !== lastText) {
        readout.current.textContent = text;
        lastText = text;
      }
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      if (on && !raf) raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", () => {
      hover = false;
    });
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      el.removeEventListener("pointermove", move);
      window.removeEventListener("resize", place);
    };
  }, []);

  useLayoutEffect(() => {
    const st = ScrollTrigger.create({
      trigger: root.current,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (s) => {
        open.current = reducedMotion
          ? 0
          : gsap.utils.clamp(0, 1, (s.progress - 0.62) / 0.38) ** 2;
      },
    });
    const ctx = gsap.context(() => {
      if (reducedMotion) return;
      gsap
        .timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top bottom",
            end: "top top",
            scrub: SCRUB,
          },
        })
        .fromTo(
          ".ln-stage",
          { clipPath: "inset(18% 12% 18% 12%)" },
          { clipPath: "inset(0% 0% 0% 0%)", ease: "none" },
        )
        .from(".ln-sealed-type", { scale: 1.25, ease: "none" }, 0);
      gsap
        .timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: "bottom bottom",
            scrub: SCRUB,
          },
        })
        .to(".ln-die", { scale: 1.12, ease: "none", duration: 1 }, 0)
        .to(
          ".ln-sealed-type",
          { yPercent: -30, ease: "none", duration: 0.62 },
          0,
        )
        .fromTo(
          ".ln-open-claim",
          { opacity: 0, y: 40 },
          { opacity: 1, y: 0, duration: 0.1 },
          0.82,
        );
    }, root);
    return () => {
      st.kill();
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={root}
      id="look-inside"
      className="relative bg-ink"
      style={{ height: "260svh" }}
    >
      <div className="ln-stage sticky top-0 h-[100svh] overflow-hidden">
        {/* ---------- the inside ---------- */}
        <div className="absolute inset-0 bg-[#0b0614]">
          <div
            className="ln-die absolute inset-[-4%] bg-cover bg-center opacity-90"
            style={{
              backgroundImage: `url(${asset("img/die.jpg")})`,
              filter: "invert(1) contrast(1.5) brightness(0.9)",
            }}
          />
          {/* heat over the die */}
          <div
            className="absolute inset-0 mix-blend-color"
            style={{
              background:
                "radial-gradient(60% 70% at 30% 40%, #a6ff4d, transparent 70%), radial-gradient(50% 60% at 75% 60%, #d22fb0, transparent 70%), radial-gradient(40% 40% at 55% 25%, #ff7a2a, transparent 70%), #4e2bd0",
            }}
          />
          <Thermal
            className="absolute left-[44%] top-[40%] w-[9vmin] aspect-square"
            hot={[0.5, 0.5]}
            heat={0.5}
            seed={41}
          />
          <pre className="absolute left-[var(--pad)] bottom-[9svh] mono text-[clamp(10px,0.9vw,13px)] leading-[1.6] text-acid whitespace-pre max-md:hidden">
            {CODE}
          </pre>
          {PINS.map((p) => (
            <div
              key={p.t}
              className="absolute flex items-start gap-2"
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
            >
              <span className="mt-1 w-2 h-2 bg-acid shrink-0" />
              <span className="flex flex-col">
                <span className="label text-bone bg-ink/70 px-1">{p.t}</span>
                <span className="mono text-[10.5px] text-bone/80 max-w-[22ch] mt-1">
                  {p.d}
                </span>
              </span>
            </div>
          ))}
          <div className="ln-open-claim absolute right-[var(--pad)] bottom-[9svh] text-right">
            <p className="loud loud-l loud-narrow text-bone">
              Nothing
              <br />
              sealed.
            </p>
            <p className="label text-acid mt-3">
              Open SIM · every layer public
            </p>
          </div>
        </div>

        {/* ---------- the seal ---------- */}
        <div ref={seal} className="ln-seal absolute inset-0 bg-ink grit">
          <div
            className="absolute inset-0"
            style={{
              background:
                "repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 7px), radial-gradient(80% 60% at 50% 40%, #232323, #0b0b0b)",
            }}
          />
          <div className="ln-sealed-type absolute inset-0 flex flex-col justify-center px-[var(--pad)] text-bone">
            <p className="aside-xl text-bone/90">Every other SIM:</p>
            <p className="loud loud-xxl text-bone/95">Sealed.</p>
          </div>
          <span className="absolute right-[var(--pad)] top-[14svh] coord text-bone/40">
            VENDOR PROPRIETARY · DO NOT OPEN
          </span>
        </div>

        {/* the lens ring */}
        <div
          ref={ring}
          className="absolute left-0 top-0 rounded-full pointer-events-none"
          style={{
            boxShadow:
              "0 0 0 1px rgba(166,255,77,0.9), 0 0 0 7px rgba(166,255,77,0.08)",
          }}
        >
          <span
            ref={readout}
            className="absolute left-1/2 top-full mt-3 -translate-x-1/2 coord text-acid whitespace-nowrap"
          />
          <span className="absolute left-1/2 top-0 w-px h-3 bg-acid" />
          <span className="absolute left-1/2 bottom-0 w-px h-3 bg-acid" />
          <span className="absolute top-1/2 left-0 h-px w-3 bg-acid" />
          <span className="absolute top-1/2 right-0 h-px w-3 bg-acid" />
        </div>
      </div>
    </section>
  );
}

"use client";

import {
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import { Waves, Pause } from "lucide-react";

const key = "lumen.motion";
const Motion = createContext({
  quiet: false,
  active: false,
  reduced: false,
  toggle: () => {},
});
export function MotionLayer({
  children,
  quiet,
}: {
  children: ReactNode;
  quiet: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(preference.matches);
    update();
    preference.addEventListener("change", update);
    try {
      setEnabled(localStorage.getItem(key) !== "off");
    } catch {
      setEnabled(true);
    }
    return () => preference.removeEventListener("change", update);
  }, []);
  function toggle() {
    try {
      localStorage.setItem(key, enabled ? "off" : "on");
    } catch {
      /* Use session state when storage is blocked. */
    }
    setEnabled(!enabled);
  }
  const active = enabled && !reduced;
  return (
    <Motion.Provider value={{ active, reduced, toggle, quiet }}>
      <div
        className="lumen-frame"
        data-motion={active ? "on" : "off"}
        data-quiet={quiet}
      >
        <div className="contours" aria-hidden="true">
          <svg viewBox="0 0 1440 780" preserveAspectRatio="none">
            {Array.from({ length: 26 }, (_, i) => (
              <path
                key={i}
                d={`M-80 ${58 + i * 14} C260 ${820 - i * 12} 550 ${380 + i * 17} 840 ${548 + i * 9} S1350 ${724 - i * 21} 1530 ${260 - i * 12}`}
              />
            ))}
          </svg>
        </div>
        {children}
        {active && !quiet && <FocusRing />}
      </div>
    </Motion.Provider>
  );
}
export function MotionControl() {
  const { active, reduced, toggle } = useContext(Motion);
  if (reduced) return null;
  const label = active
    ? "Pause background and cursor effects"
    : "Enable background and cursor effects";
  return (
    <button
      className="motion-control"
      title={label}
      aria-label={label}
      onClick={toggle}
    >
      {active ? <Waves size={20} /> : <Pause size={17} />}
    </button>
  );
}

// Keep the native pointer accurate. The additional focus ring only runs while moving.
function FocusRing() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ring = ref.current!;
    const fine = matchMedia("(any-hover: hover) and (any-pointer: fine)");
    let x = 0,
      y = 0,
      tx = 0,
      ty = 0,
      frame = 0;
    function draw() {
      x += (tx - x) * 0.34;
      y += (ty - y) * 0.34;
      ring.style.transform = `translate3d(${x}px,${y}px,0)`;
      frame =
        Math.abs(x - tx) + Math.abs(y - ty) > 0.3
          ? requestAnimationFrame(draw)
          : 0;
    }
    function hide() {
      ring.removeAttribute("data-visible");
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function move(event: PointerEvent) {
      const target = event.target;
      if (
        !fine.matches ||
        event.pointerType !== "mouse" ||
        !(target instanceof Element) ||
        target.closest(
          "input,textarea,select,dialog,canvas,[contenteditable],.viewer,.seatmap,[disabled],iframe",
        )
      ) {
        hide();
        return;
      }
      tx = event.clientX;
      ty = event.clientY;
      if (!ring.dataset.visible) {
        x = tx;
        y = ty;
        ring.dataset.visible = "yes";
      }
      ring.dataset.focused = target.closest("a,button,summary,label")
        ? "yes"
        : "no";
      if (!frame) frame = requestAnimationFrame(draw);
    }
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("blur", hide);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      hide();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("blur", hide);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);
  return <div ref={ref} aria-hidden="true" className="focus-ring" />;
}

// A low-resolution, capped canvas keeps the effect independent of layout and the seat renderer.
export function Atmosphere({ scene }: { scene: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { active, quiet } = useContext(Motion);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active || quiet) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rain = scene === "batman",
      sand = scene === "dune";
    let frame = 0,
      last = 0,
      elapsed = 0,
      visible = false;
    const grains = Array.from({ length: rain ? 165 : 120 }, () => ({
      u: Math.random(),
      v: Math.random(),
      depth: 0.18 + 0.82 * Math.random(),
      phase: Math.random() * Math.PI * 2,
    }));
    function resize() {
      const scale = Math.min(1, 1680 / canvas!.clientWidth);
      canvas!.width = Math.round(canvas!.clientWidth * scale);
      canvas!.height = Math.round(canvas!.clientHeight * scale);
    }
    function render(t: number) {
      frame = requestAnimationFrame(render);
      if (t - last < 40) return;
      elapsed += Math.min(75, t - last) / 1000;
      last = t;
      const w = canvas!.width,
        h = canvas!.height;
      ctx!.clearRect(0, 0, w, h);
      ctx!.strokeStyle = rain ? "#ffe9d9" : "#fff5da";
      ctx!.fillStyle = sand ? "#ffdf93" : "#fff5e4";
      for (const { u, v, depth: d, phase } of grains) {
        const x =
          ((((u + elapsed * d * (rain ? -0.022 : sand ? 0.078 : 0.009)) % 1) +
            1) %
            1) *
          w;
        const y =
          ((v + elapsed * d * (rain ? 0.75 : sand ? 0.016 : 0.006)) % 1) * h;
        const light = (0.57 + 0.42 * Math.sin(phase + elapsed * d * 1.9)) * d;
        if (rain) {
          ctx!.globalAlpha = 0.36 * light;
          ctx!.beginPath();
          ctx!.moveTo(x, y);
          ctx!.lineTo(x - d * 3, y + 27 * d);
          ctx!.stroke();
        } else {
          ctx!.globalAlpha = light;
          ctx!.beginPath();
          ctx!.arc(
            x,
            y + Math.sin(phase + elapsed * d) * (sand ? 13 : 2),
            0.36 + d * d * 1.05,
            0,
            Math.PI * 2,
          );
          ctx!.fill();
        }
      }
    }
    function sync() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) frame = requestAnimationFrame(render);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const size = new ResizeObserver(resize);
    resize();
    size.observe(canvas);
    observer.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, scene, quiet]);
  return active && !quiet ? (
    <canvas ref={ref} className="atmosphere" aria-hidden="true" />
  ) : null;
}

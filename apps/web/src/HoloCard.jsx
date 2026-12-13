import React, { useEffect, useRef } from "react";

// Spring-damped 3D perspective tilt + specular sheen. Only ticks while moving or settling.
export function HoloCard({ className = "", children, settle = false, maxTilt = 4.2, style }) {
  const ref = useRef(null);
  const state = useRef({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    glare: 0,
    targetRx: 0,
    targetRy: 0,
    targetGx: 50,
    targetGy: 50,
    targetGlare: 0,
    raf: 0,
    rect: null,
  });

  useEffect(() => {
    return () => cancelAnimationFrame(state.current.raf);
  }, []);

  function step() {
    const s = state.current;
    const el = ref.current;
    if (!el) {
      s.raf = 0;
      return;
    }

    const ease = 0.14;
    s.rx += (s.targetRx - s.rx) * ease;
    s.ry += (s.targetRy - s.ry) * ease;
    s.gx += (s.targetGx - s.gx) * ease;
    s.gy += (s.targetGy - s.gy) * ease;
    s.glare += (s.targetGlare - s.glare) * ease;

    el.style.setProperty("--rx", s.rx.toFixed(3) + "deg");
    el.style.setProperty("--ry", s.ry.toFixed(3) + "deg");
    el.style.setProperty("--gx", s.gx.toFixed(2) + "%");
    el.style.setProperty("--gy", s.gy.toFixed(2) + "%");
    el.style.setProperty("--glare-opacity", s.glare.toFixed(3));

    const settled =
      Math.abs(s.targetRx - s.rx) < 0.015 &&
      Math.abs(s.targetRy - s.ry) < 0.015 &&
      Math.abs(s.targetGlare - s.glare) < 0.008;

    if (settled) {
      s.rx = s.targetRx;
      s.ry = s.targetRy;
      s.glare = s.targetGlare;
      el.style.setProperty("--rx", s.rx.toFixed(2) + "deg");
      el.style.setProperty("--ry", s.ry.toFixed(2) + "deg");
      el.style.setProperty("--glare-opacity", s.glare.toFixed(2));
      s.raf = 0;
      return;
    }

    s.raf = requestAnimationFrame(step);
  }

  function schedule() {
    if (!state.current.raf) {
      state.current.raf = requestAnimationFrame(step);
    }
  }

  function handleEnter(e) {
    if (e.pointerType !== "mouse") return;
    const el = ref.current;
    if (el) state.current.rect = el.getBoundingClientRect();
  }

  function handleMove(e) {
    if (e.pointerType !== "mouse") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = ref.current;
    if (!el) return;
    const rect = state.current.rect || (state.current.rect = el.getBoundingClientRect());
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    state.current.targetRy = (px - 0.5) * maxTilt * 2;
    state.current.targetRx = (0.5 - py) * maxTilt * 2;
    state.current.targetGx = px * 100;
    state.current.targetGy = py * 100;
    state.current.targetGlare = 1;
    schedule();
  }

  function handleLeave() {
    state.current.rect = null;
    state.current.targetRx = 0;
    state.current.targetRy = 0;
    state.current.targetGlare = 0;
    schedule();
  }

  return (
    <article
      ref={ref}
      style={style}
      className={`holo-card ${settle ? "ticket-settle " : ""}${className}`.trim()}
      onPointerEnter={handleEnter}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      <div className="holo-glare" aria-hidden="true" />
      {children}
    </article>
  );
}

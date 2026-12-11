// Smooth 3D sculpture & atmospheric backdrop renderer using depth-sorted facets and orbital curves.

function buildTorusMesh(rings = 112, sides = 14) {
  const tau = Math.PI * 2;
  const mesh = [];
  const centre = (t) => {
    const r = 1.2 + 0.43 * Math.cos(3 * t);
    return [r * Math.cos(2 * t), r * Math.sin(2 * t), 0.6 * Math.sin(3 * t)];
  };
  for (let i = 0; i < rings; i++) {
    const t = (tau * i) / rings;
    const p = centre(t);
    const q = centre(t + 0.001);
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const [x, y, z] = [d[0] / len, d[1] / len, d[2] / len];
    const l = Math.hypot(x, y) || 1;
    const u = [y / l, -x / l, 0];
    const v = [(z * x) / l, (z * y) / l, -l];
    const ring = [];
    for (let j = 0; j < sides; j++) {
      const a = (tau * j) / sides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ring.push([
        p[0] + 0.19 * (u[0] * ca + v[0] * sa),
        p[1] + 0.19 * (u[1] * ca + v[1] * sa),
        p[2] + 0.19 * (u[2] * ca + v[2] * sa),
      ]);
    }
    mesh.push(ring);
  }
  return { mesh, rings, sides };
}

function buildOrbitalParticles(count = 36) {
  const particles = [];
  for (let i = 0; i < count; i++) {
    const phi = (i * 2.399963) % (Math.PI * 2);
    const radius = 1.6 + ((i * 17) % 100) / 80;
    const y = (((i * 37) % 100) / 50 - 1) * 1.1;
    const speed = 0.2 + ((i * 13) % 10) * 0.032;
    const size = 0.9 + ((i * 7) % 3) * 0.55;
    const hue = i % 3 === 0 ? 172 : i % 3 === 1 ? 198 : 254;
    particles.push({ phi, radius, y, speed, size, hue });
  }
  return particles;
}

export function mountScene(canvas, options = {}) {
  const { paused = false, mode = "sculpture" } =
    typeof options === "boolean" ? { paused: options, mode: "sculpture" } : options;
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const isBackdrop = mode === "backdrop";
  const { mesh, rings, sides } = isBackdrop
    ? { mesh: [], rings: 0, sides: 0 }
    : buildTorusMesh(112, 14);
  const particles = buildOrbitalParticles(isBackdrop ? 44 : 34);

  let w = 0;
  let h = 0;
  let frame = 0;
  let phase = 0.55;
  let px = 0;
  let py = 0;
  let mx = 0;
  let my = 0;
  let last = 0;
  let visible = true;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  function projectPoint([x, y, z], a, b, scale, cx, cy, camDist = 5.6) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    const u = x * ca - y * sa;
    const v = x * sa + y * ca;
    const depth = v * sb + z * cb;
    const k = camDist / Math.max(1.25, camDist - depth);
    return [cx + u * k * scale, cy + (v * cb - z * sb) * k * scale, depth, k];
  }

  function drawGyroRing(radius, tiltX, tiltY, spin, a, b, scale, cx, cy, color, dash = false) {
    const steps = 72;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (Math.PI * 2 * i) / steps + spin;
      const x = Math.cos(t) * radius;
      const y = Math.sin(t) * radius;
      const y1 = y * Math.cos(tiltX);
      const z1 = y * Math.sin(tiltX);
      const x2 = x * Math.cos(tiltY) + z1 * Math.sin(tiltY);
      const z2 = -x * Math.sin(tiltY) + z1 * Math.cos(tiltY);
      const [sx, sy] = projectPoint([x2, y1, z2], a, b, scale, cx, cy);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = dash ? 0.9 : 1.1;
    if (dash) ctx.setLineDash([3, 9]);
    ctx.stroke();
    ctx.restore();
  }

  function drawBackdrop() {
    const cx = w * 0.5;
    const cy = h * 0.4;
    const scale = Math.min(w, h) * 0.44;
    const a = phase * 0.2 + px * 0.06;
    const b = 0.94 + py * 0.05;

    drawGyroRing(2.15, 1.16, 0.14, phase * 0.08, a, b, scale, cx, cy, "rgba(156, 246, 228, 0.05)", true);
    drawGyroRing(2.7, 1.24, -0.16, -phase * 0.06, a, b, scale, cx, cy, "rgba(181, 168, 255, 0.04)", false);

    for (const p of particles) {
      const ang = p.phi + phase * p.speed * 0.18;
      const pt = [Math.cos(ang) * p.radius * 1.45, Math.sin(ang) * p.radius * 1.45, p.y];
      const [sx, sy, depth, k] = projectPoint(pt, a, b, scale, cx, cy, 6.4);
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
      const alpha = Math.max(0.06, Math.min(0.42, (depth + 2.4) / 5.2));
      const r = Math.max(0.6, p.size * k * 0.78);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 82%, 78%, ${alpha})`;
      ctx.fill();
    }
  }

  function drawSculpture() {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = Math.min(w * 0.245, h * 0.295);
    const a = phase + px * 0.22;
    const b = 0.65 + py * 0.18;

    const glow = ctx.createRadialGradient(cx, cy, scale * 0.1, cx, cy, scale * 2.2);
    glow.addColorStop(0, "rgba(156, 246, 228, 0.11)");
    glow.addColorStop(0.5, "rgba(181, 168, 255, 0.06)");
    glow.addColorStop(1, "rgba(6, 7, 13, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    drawGyroRing(2.15, 0.96, 0.34, phase * 0.38, a, b, scale, cx, cy, "rgba(156, 246, 228, 0.18)", true);
    drawGyroRing(2.44, -0.78, 0.6, -phase * 0.28, a, b, scale, cx, cy, "rgba(181, 168, 255, 0.16)", false);

    const vertices = mesh.map((row) => row.map((pt) => projectPoint(pt, a, b, scale, cx, cy)));
    const panels = [];
    for (let i = 0; i < rings; i++) {
      const row = vertices[i];
      const next = vertices[(i + 1) % rings];
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        const p0 = row[j];
        const p1 = next[j];
        const p2 = next[k];
        const p3 = row[k];
        const zAvg = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25;
        panels.push({ pts: [p0, p1, p2, p3], zAvg });
      }
    }
    panels.sort((pA, pB) => pA.zAvg - pB.zAvg);

    for (const { pts, zAvg } of panels) {
      const [x, y] = pts[0];
      const light = Math.max(0, Math.min(1, (zAvg + 1.8) / 3.6));
      const hue = 172 + (x / Math.max(1, w)) * 96;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.closePath();
      ctx.fillStyle = `hsla(${hue}, 62%, ${7 + 21 * light}%, ${0.72 + 0.24 * light})`;
      ctx.fill();
      ctx.strokeStyle = `hsla(${hue}, 88%, ${52 + 34 * light}%, ${0.14 + 0.48 * light})`;
      ctx.lineWidth = 0.65;
      ctx.stroke();
    }

    for (const p of particles) {
      const ang = p.phi + phase * p.speed;
      const pt = [Math.cos(ang) * p.radius, Math.sin(ang) * p.radius, p.y];
      const [sx, sy, depth, k] = projectPoint(pt, a, b, scale, cx, cy);
      const alpha = Math.max(0.12, Math.min(0.75, (depth + 2.2) / 4.4));
      const r = Math.max(0.7, p.size * k * 0.8);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 90%, 78%, ${alpha})`;
      ctx.fill();
    }
  }

  function draw(time) {
    frame = 0;
    const animate = visible && !document.hidden && !motion.matches && !paused;
    if (animate && last) {
      const dt = Math.min(time - last, 48);
      phase += dt * (isBackdrop ? 0.00022 : 0.00038);
    }
    last = time;
    px += (mx - px) * 0.055;
    py += (my - py) * 0.055;
    ctx.clearRect(0, 0, w, h);

    if (w > 0 && h > 0) {
      if (isBackdrop) drawBackdrop();
      else drawSculpture();
    }

    if (animate) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    last = 0;
    frame = requestAnimationFrame(draw);
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    w = box.width;
    h = box.height;
    const d = Math.min(1.75, devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(w * d));
    canvas.height = Math.max(1, Math.round(h * d));
    ctx.setTransform(d, 0, 0, d, 0, 0);
    refresh();
  }

  function move(e) {
    if (!w || !h) return;
    const r = canvas.getBoundingClientRect();
    mx = (2 * (e.clientX - r.left)) / w - 1;
    my = (2 * (e.clientY - r.top)) / h - 1;
  }

  const target = isBackdrop ? window : canvas;
  const ro = new ResizeObserver(resize);
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    refresh();
  });
  ro.observe(canvas);
  io.observe(canvas);
  target.addEventListener("pointermove", move, { passive: true });
  motion.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  resize();

  return () => {
    ro.disconnect();
    io.disconnect();
    cancelAnimationFrame(frame);
    target.removeEventListener("pointermove", move);
    motion.removeEventListener("change", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

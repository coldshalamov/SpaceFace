import { onUiFrame } from './uiFrameClock.js';

// Launch is the targeting computer coming online. A single pulse leaves
// the pilot, splits at six points and dies as it crosses the edge of the glass.
// The flyable area stays clear. Stroke only the rim, never fill the screen.
const TAU = Math.PI * 2;
const DURATION = 645;

function ignitionPoint(state) {
  const eye = state?.render?.camera;
  const at = state?.entities?.get?.(state.playerId)?.pos;
  if (!eye?.isPerspectiveCamera || !at) return null;
  const origin = state.world?.frameOrigin;
  const ndc = eye.position.clone().set(at.x - (origin?.x ?? 0), at.y ?? 0, at.z - (origin?.z ?? 0)).project(eye);
  return Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && Math.abs(ndc.z) < 1 ? ndc : null;
}

function wavePrinter(canvas, ctx, swarm, at) {
  const { width, height } = canvas;
  const scale = height / 720;
  const cx = width * .5 * (1 + (at?.x ?? 0)), cy = height * .5 * (1 - (at?.y ?? 0));
  const reach = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';

  // Each channel draws its entire contour in one stroke. No canvas readback,
  // blur, per-frame image allocation or extra work in the world renderer.
  function stroke(color, weight, alpha) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(.75, weight * scale);
    ctx.globalAlpha = alpha;
    ctx.stroke();
  }

  return t => {
    const travel = 1 - (1 - t) ** 1.62;
    const radius = 37 * scale + travel * reach;
    const energy = Math.min(.84, .43 + t * 5, (1 - t) ** 2 * 1.86);
    const fold = Math.min(33 * scale, .14 * radius) * (1 - t);
    const gap = .017 + t * .085;
    ctx.clearRect(-cx, -cy, width, height);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const start = i * TAU / 6 + t * .16 - .21;
      ctx.moveTo(radius * Math.cos(start + gap), radius * Math.sin(start + gap));
      ctx.arc(0, 0, radius, start + gap, start + TAU / 6 - gap);
    }
    stroke('#166de7', 13, energy * .11);
    stroke('#18d7ff', 4, energy * .48);
    stroke('#f4ffff', 1.5, energy);

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const axis = i * TAU / 6 + t * .16 - .21;
      for (const side of [-1, 1]) {
        for (let j = 0; j <= 22; j++) {
          const u = j / 22;
          const angle = axis + side * u * .48;
          // Forks pull towards the crest again before breaking into sparks.
          const bend = Math.sin(u * Math.PI * 2 - t * 4);
          const r = radius - fold * (.86 + bend + .16 * Math.sin(27 * u + i - t * 16));
          const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
          if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
      }
    }
    stroke('#057dfc', 4.5, energy * .23);
    stroke('#88f6ff', 1, energy * .82);

    ctx.beginPath();
    for (let i = 0; i < 66; i++) {
      const a = TAU * i / 66 + .08 * Math.sin(i * 19);
      const seed = (i * .61803399) % 1;
      const inner = radius * (.74 + .49 * seed);
      const outer = inner + (4 + 33 * seed ** 3) * scale * (1 - t);
      const x = Math.cos(a), y = Math.sin(a);
      ctx.moveTo(x * inner, y * inner);
      ctx.lineTo(x * outer, y * outer);
    }
    stroke(swarm ? '#ffb95e' : '#adf8ff', 1.3, energy * .91);
  };
}

export function playLaunchWave(doc, scene, state) {
  const host = doc.defaultView;
  const classes = doc.documentElement?.classList;
  const reduced = () => classes?.contains('sf-reduce-motion') || classes?.contains('sf-reduce-flash');
  if (!host?.innerWidth || !host.innerHeight || !doc.body || reduced()) return;
  let canvas, print, start;
  const stop = () => {
    off();
    canvas?.remove();
    canvas = print = null;
  };
  // Do no raster work on the reveal path. The first regular UI tick owns the
  // transient layer, between the world (0) and the entire UI root (10).
  const off = onUiFrame(now => {
    if (reduced() || doc.hidden) return stop();
    try {
      if (!canvas) {
        canvas = doc.createElement('canvas');
        const ratio = Math.min(1, 1600 / host.innerWidth, 960 / host.innerHeight);
        canvas.width = Math.round(host.innerWidth * ratio);
        canvas.height = Math.round(host.innerHeight * ratio);
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
        const ctx = canvas.getContext('2d');
        if (!ctx) return stop();
        print = wavePrinter(canvas, ctx, scene === 'swarm', ignitionPoint(state));
        doc.body.appendChild(canvas);
        start = now;
      }
      const t = (now - start) / DURATION;
      if (t >= 1) return stop();
      print(t);
    } catch {
      // Canvas allocation or presentation can fail under memory pressure.
      stop();
    }
  });
  return stop;
}

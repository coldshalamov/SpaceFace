import { onUiFrame } from './uiFrameClock.js';

// A stationary print screen. The pressure wave travels through the dots, so
// their pitch never balloons with the radius or swims over the flight picture.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const SPECTRUM = [
  [88, 255, 207], [60, 201, 255], [89, 110, 255], [191, 91, 255],
  [255, 75, 168], [255, 98, 64], [255, 205, 75], [177, 254, 97],
];
const DURATION = 1080;

function spectrum(index) {
  const a = SPECTRUM[index >> 5];
  const b = SPECTRUM[((index >> 5) + 1) % SPECTRUM.length];
  const t = (index & 31) / 32;
  const channel = i => Math.round(a[i] + (b[i] - a[i]) * t);
  return channel(0) | (channel(1) << 8) | (channel(2) << 16);
}

// Fold the same diamond into itself at half scale. Keep only contour lines,
// like traces on a board. They stay registered to the screen while the moving
// ribbon exposes first the large paths, then the hairlines nested inside them.
function etching(x, y) {
  let line = 0;
  for (let size = 24; size >= 6; size /= 2) {
    x = Math.abs(x % (2 * size) - size);
    y = Math.abs(y % (2 * size) - size);
    const edge = Math.abs(x + y - size * .75);
    line = Math.max(line, (1 - edge * .72) * (.48 + size / 46));
  }
  return line;
}

function wavePrinter(canvas, ctx, swarm) {
  const { width, height } = canvas;
  const cols = width / 3, rows = height / 3;
  const reach = Math.hypot(cols, rows) / 2;
  const frame = ctx.createImageData(width, height);
  const pixels = new Uint32Array(frame.data.buffer);
  const colors = Uint32Array.from({ length: 256 }, (_, i) => spectrum(i));
  const traces = new Float32Array(48 * 48);
  for (let i = 0; i < traces.length; i++) traces[i] = etching(i % 48, Math.floor(i / 48));
  // Sample the cross-section once. A thin leading filament, a broad ribbon
  // and successively fainter interference fringes, all measured in dot pitches.
  const ink = new Float32Array(320);
  for (let i = 0; i < ink.length; i++) {
    const d = i / 4;
    const crest = Math.exp(-((d - 4) ** 2) / 1.5625);
    const ribbon = Math.exp(-((d - 20) ** 2) / 64);
    const echo = Math.cos(d * .32 + d * d * .001);
    ink[i] = .58 * crest + (.66 * ribbon + .32 * echo ** 4) * Math.min(1, d / 12, (80 - d) / 55);
  }
  return t => {
    const radius = 17 + (reach + 44) * (1 - (1 - t) ** 1.28);
    const strength = Math.min(1, .3 + t * 7, (1 - t) * 3);
    pixels.fill(0);
    for (let y = 0; y < rows; y++) {
      const dy = Math.abs(y + .5 - rows / 2);
      for (let x = 0; x < cols; x++) {
        const dx = Math.abs(x + .5 - cols / 2);
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r < 12 || r > radius + 10 || r < radius - 96) continue;
        // Swarm cuts the ripple into eight facets with interlocking chevrons.
        // Adventure bends the circular wake like a gently flexing record groove.
        const fold = Math.min(dx, dy);
        const warp = swarm
          ? Math.max(dx, dy) + .4142 * fold - r + Math.abs((fold + t * 22) % 12 - 6)
          : (1.4 + 3 * t) * Math.sin(9 * fold / r + r * .085 - t * 9);
        const phase = Math.floor((radius - r - warp) * 4);
        if (phase < 0 || phase >= ink.length) continue;
        const threshold = (BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16;
        const trace = traces[Math.floor(dy % 48) * 48 + Math.floor(dx % 48)];
        const lattice = trace * Math.min(1, phase / 45, (320 - phase) / 140);
        const amount = (ink[phase] + lattice * .78) * strength * Math.min(1, (r - 12) / 14);
        const coverage = amount - threshold * (1 - .55 * lattice);
        if (coverage <= 0) continue;
        const hue = (swarm ? 188 : 14) + phase * .46 + (x - cols / 2) * 67 / r - t * 110 + trace * 19;
        const alpha = Math.min(226, coverage * 420) | 0;
        const dot = colors[hue & 255] | (alpha << 24);
        const p = (y * width + x) * 3;
        pixels[p] = pixels[p + 1] = pixels[p + width] = pixels[p + width + 1] = dot;
      }
    }
    ctx.putImageData(frame, 0, 0);
  };
}

export function playLaunchWave(doc, scene) {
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
        const pitch = Math.max(3, host.innerWidth / 384, host.innerHeight / 256);
        canvas.width = 3 * Math.round(host.innerWidth / pitch);
        canvas.height = 3 * Math.round(host.innerHeight / pitch);
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
        const ctx = canvas.getContext('2d');
        if (!ctx) return stop();
        print = wavePrinter(canvas, ctx, scene === 'swarm');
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

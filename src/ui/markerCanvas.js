import { HUD_TEXT_FLOOR_PX } from './hudSize.js';
import { watchPalette } from './accessibility.js';
import { projectHullRim } from './flightViewProjection.js';
// One full-screen 2D canvas for non-interactive flight world markers.
// The HUD writes CSS-pixel geometry; this module owns resizing, DPR scaling and the palette.
export function createMarkerCanvas(host, { before = null, label = 'Flight world markers' } = {}) {
  if (!host || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.className = 'sf-marker-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  if (before && before.parentNode === host) host.insertBefore(canvas, before);
  else host.appendChild(canvas);
  const ctx = canvas.getContext && canvas.getContext('2d', { alpha: true });
  let width = 0;
  let height = 0;
  let dpr = 1;
  const colors = Object.create(null);
  let dataFont = 'monospace';
  let readFont = 'sans-serif';

  // The HUD's tokens live on #hud (not :root) and its type sizes are calc()/max() expressions scaled
  // by the player's text-size setting. A custom-property read returns the unresolved expression, so
  // the canvas resolves both through one hidden probe inside the HUD: inherited tokens plus a real
  // computed font-size/font-family, exactly what the DOM labels it replaced were drawn with.
  // uiRoot inserts the shared canvas immediately before #hud. Embedded HUDs own it directly.
  const styleRoot = before || host;
  let probe = null;
  function ensureProbe() {
    if (probe && probe.isConnected !== false && probe.parentNode === styleRoot) return probe;
    if (probe && probe.parentNode) probe.parentNode.removeChild(probe);
    probe = null;
    if (!styleRoot || typeof styleRoot.appendChild !== 'function') return null;
    probe = document.createElement('span');
    probe.className = 'sf-marker-canvas__probe';
    if (typeof probe.setAttribute === 'function') probe.setAttribute('aria-hidden', 'true');
    if (probe.style) {
      probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;'
        + 'font-family:var(--hud-data);font-size:var(--dp-fs-data);';
    }
    styleRoot.appendChild(probe);
    return probe;
  }

  function refreshPalette() {
    stamps.clear();
    const source = ensureProbe() || document.documentElement;
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(source) : null;
    const read = (name, fallback) => {
      const value = style && typeof style.getPropertyValue === 'function' ? style.getPropertyValue(name).trim() : '';
      return value || fallback;
    };
    colors.paper = read('--hud-paper', 'rgb(236 244 253 / .97)');
    colors.muted = read('--hud-muted', 'rgb(178 199 222 / .8)');
    colors.cyan = read('--hud-cyan', '#7fd8ff');
    colors.amber = read('--hud-amber', '#f2b950');
    colors.signal = read('--k-signal', '#e6b478');
    colors.red = read('--k-red', '#ff4d3d');
    colors.hostile = read('--sf-hostile', '#ff5038');
    colors.friendly = read('--sf-friendly', '#c9c4b6');
    colors.neutral = read('--sf-neutral', '#8f8d88');
    colors.phos = read('--dp-phos', '#dfeeff');
    colors.lamp = read('--dp-lamp', '#f2b950');
    colors.lampHot = read('--dp-lamp-hot', '#ffd98c');
    colors.lampDim = read('--dp-lamp-dim', '#8a6b3a');
    colors.lampBloom = read('--dp-lamp-bloom', 'rgb(242 185 80 / .34)');
    colors.danger = read('--dp-danger', '#ff5038');
    colors.dangerBloom = read('--dp-danger-bloom', 'rgb(255 80 56 / .38)');
    colors.void = read('--dp-void', '#07090d');
    colors.ink = read('--dp-ink', '#e8e2d4');
    colors.hair = read('--k-hair', 'rgb(240 229 207 / .18)');
    colors.bone38 = read('--k-bone-38', 'rgb(240 229 207 / .38)');
    colors.bone62 = read('--k-bone-62', 'rgb(240 229 207 / .62)');
    colors.good = '#78f096';
    const probed = probe && source === probe && style ? style : null;
    dataFont = (probed && probed.fontFamily) || read('--hud-data', 'monospace') || 'monospace';
    readFont = read('--k-text', dataFont) || dataFont;
    colors.readFont = readFont;
    colors.dataFont = dataFont;
    const size = Number.parseFloat((probed && probed.fontSize) || read('--dp-fs-data', '12px'));
    colors.dataSize = Number.isFinite(size) ? Math.max(HUD_TEXT_FLOOR_PX, size) : HUD_TEXT_FLOOR_PX;
    // Faces and the text-scale setting for the world marks drawn here instead of in their old DOM
    // layers (threat halo tags, mine counts, CM words): the same tokens those layers' CSS read.
    colors.faceRead = read('--dp-face-read', '"Instrument Sans", "Segoe UI", sans-serif');
    colors.faceNumeral = read('--dp-face-numeral', colors.faceRead);
    colors.bodyFont = (probed && probed.fontFamily) || readFont;
    const textScale = Number.parseFloat(read('--sf-text-scale', '1'));
    colors.textScale = Number.isFinite(textScale) && textScale > 0 ? textScale : 1;
    colors.inkDim = read('--dp-ink-dim', '#b7b4a6');
  }

  function resize() {
    const w = Math.max(1, Math.round((typeof window !== 'undefined' && window.innerWidth) || host.clientWidth || 1280));
    const h = Math.max(1, Math.round((typeof window !== 'undefined' && window.innerHeight) || host.clientHeight || 720));
    const nextDpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    if (w === width && h === height && nextDpr === dpr) return;
    if (nextDpr !== dpr) clearSprites();
    width = w; height = h; dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }

  function begin() {
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    return ctx;
  }

  function font(size = 12, weight = 700, family = dataFont) {
    return `${weight} ${size}px ${family}`;
  }

  // ---- Word sprites ---------------------------------------------------------------------------
  // Every word this canvas paints is rasterised once into a small detached canvas, keyed by all
  // that changes its pixels (text, font, fill, shadow, tracking, stretch, baseline, pixel ratio),
  // and blitted each frame with one drawImage at a device-pixel origin. A font, letter-spacing or
  // measure call on this canvas (it is in the document) made the browser bring the page's styles
  // up to date and shape the text again every frame: the threat halo's edge tags alone cost 44 ms
  // of every second of an Adventure fight. Same rule as the minimap's label sprites.
  const SPRITE_MAX = 160;
  const sprites = new Map();
  let spareSprite = null;
  function detachedContext() {
    const el = typeof document !== 'undefined' && typeof document.createElement === 'function' ? document.createElement('canvas') : null;
    if (!el || el === canvas) return null;
    const g = typeof el.getContext === 'function' ? el.getContext('2d') : null;
    return g && typeof g.fillText === 'function' ? g : null;
  }
  // A caller that paints the same word style every frame (the threat halo's edge tags) passes a
  // frozen options object: its specs are kept per text, so a hit is two map reads instead of
  // building the font and key strings for every word of every frame.
  let stableSpecs = new WeakMap();
  let stableSpecsFont = '';
  // Fixed glowing marks, keyed by look and by where the centre falls inside a device pixel, in
  // quarters: a live shadow blur per shape was the cost, and a blit at whole pixels repeats it.
  const STAMP_MAX = 512;
  const stamps = new Map();

  /** Blit `draw(g, a, b, c, d)` (centred on the origin, within `half` CSS px) at (x, y). False: draw it live. */
  function stamp(context, look, x, y, half, draw, a, b, c, d) {
    const qx = Math.round(x * dpr * 4) / 4;
    const qy = Math.round(y * dpr * 4) / 4;
    const px = Math.floor(qx);
    const py = Math.floor(qy);
    const key = `${look}|${qx - px}|${qy - py}`;
    const reach = Math.ceil(half * dpr);
    const side = reach * 2 + 1;
    let sprite = stamps.get(key);
    if (!sprite) {
      const g = detachedContext();
      if (!g || !g.canvas) return false;
      g.canvas.width = side;
      g.canvas.height = side;
      g.setTransform(dpr, 0, 0, dpr, reach + qx - px, reach + qy - py);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      draw(g, a, b, c, d);
      if (stamps.size >= STAMP_MAX) stamps.clear();
      sprite = g.canvas;
      stamps.set(key, sprite);
    }
    context.drawImage(sprite, (px - reach) / dpr, (py - reach) / dpr, side / dpr, side / dpr);
    return true;
  }

  function clearSprites() {
    stamps.clear();
    sprites.clear();
    spareSprite = null;
    stableSpecs = new WeakMap();
  }
  // A face that lands after a word was rasterised would leave that word in the fallback face.
  const fonts = typeof document !== 'undefined' && document.fonts && typeof document.fonts.addEventListener === 'function' ? document.fonts : null;
  if (fonts) fonts.addEventListener('loadingdone', clearSprites);

  function applyWordStyle(g, spec) {
    g.font = spec.font;
    g.letterSpacing = spec.tracking;
    if (spec.stretch) { try { g.fontStretch = spec.stretch; } catch (_) { /* older canvas */ } }
    g.textAlign = 'left';
    g.textBaseline = spec.baseline;
  }
  // The shadow passes a word wears, in draw order (each pass fills the word once).
  //   ink:  the hard 1 px drop every HUD word carries, under the word
  //   soft: the label plate's text shadow (0 1px 2px rgb(0 0 0 / .8))
  //   glow: INK_SHADOW, '0 1px 2px #000, 0 0 7px rgba(0,0,0,.9)'
  const WORD_SHADOWS = {
    ink: { pad: 2, passes: [{ fill: 'rgba(0,0,0,.82)', dx: 1, dy: 1 }, {}] },
    soft: { pad: 4, passes: [{ color: 'rgb(0 0 0 / .8)', blur: 2, oy: 1 }] },
    glow: { pad: 10, passes: [{ color: 'rgba(0,0,0,.9)', blur: 7 }, { color: '#000', blur: 2, oy: 1 }] },
    none: { pad: 1, passes: [{}] },
  };
  function paintWordPasses(g, text, fill, passes, x, y) {
    for (let i = 0; i < passes.length; i++) {
      const p = passes[i];
      g.fillStyle = p.fill || fill;
      g.shadowColor = p.color || 'rgba(0,0,0,0)';
      g.shadowBlur = p.blur || 0;
      g.shadowOffsetX = 0;
      g.shadowOffsetY = p.oy || 0;
      g.fillText(text, x + (p.dx || 0), y + (p.dy || 0));
    }
  }

  function rasteriseWord(text, spec, shadow) {
    let g = null;
    if (spareSprite) { g = spareSprite; spareSprite = null; } else g = detachedContext();
    if (!g || !g.canvas) return null;
    // Measured on the word's own canvas with its state fresh (a size write resets it), so the
    // advance carries exactly the letter spacing and stretch the word is painted with; a shared
    // measuring canvas would carry one word's stretch (the condensed mine count) into the next.
    g.canvas.width = 1;
    applyWordStyle(g, spec);
    const m = g.measureText(text);
    const advance = Number(m && m.width) || 0;
    const size = spec.size;
    const finiteOr = (v, fallback) => (Number.isFinite(v) ? v : fallback);
    const inkL = -finiteOr(m && m.actualBoundingBoxLeft, 0);
    const inkR = finiteOr(m && m.actualBoundingBoxRight, advance);
    const inkT = -finiteOr(m && m.actualBoundingBoxAscent, size);
    const inkB = finiteOr(m && m.actualBoundingBoxDescent, size);
    const pad = shadow.pad;
    // The sprite's CSS box around the text origin, whole pixels so the origin keeps its place.
    const L = Math.floor(Math.min(inkL, 0)) - pad;
    const T = Math.floor(inkT) - pad;
    const R = Math.ceil(Math.max(inkR, advance)) + pad;
    const B = Math.ceil(inkB) + pad;
    const pw = Math.max(1, Math.ceil((R - L) * dpr));
    const ph = Math.max(1, Math.ceil((B - T) * dpr));
    g.canvas.width = pw;
    g.canvas.height = ph;
    g.setTransform(dpr, 0, 0, dpr, -L * dpr, -T * dpr);
    g.clearRect(L, T, R - L, B - T);
    applyWordStyle(g, spec);
    paintWordPasses(g, text, spec.fill, shadow.passes, 0, 0);
    return { g, canvas: g.canvas, L, T, w: pw / dpr, h: ph / dpr, advance };
  }

  function wordSpec(text, o) {
    const size = o.size || 12;
    const spec = {
      font: font(size, o.weight || 700, o.family || dataFont),
      size,
      fill: o.fill || colors.paper,
      tracking: o.tracking ? (size * o.tracking).toFixed(2) + 'px' : '0px',
      stretch: o.stretch || '',
      baseline: o.baseline || 'middle',
      shadow: WORD_SHADOWS[o.shadow] ? o.shadow : 'ink',
    };
    spec.key = `${dpr}|${spec.shadow}|${spec.font}|${spec.fill}|${spec.tracking}|${spec.stretch}|${spec.baseline}|${text}`;
    return spec;
  }

  function stableSpec(text, o) {
    if (stableSpecsFont !== dataFont) { stableSpecs = new WeakMap(); stableSpecsFont = dataFont; }
    let byText = stableSpecs.get(o);
    if (!byText) { byText = new Map(); stableSpecs.set(o, byText); }
    let spec = byText.get(text);
    if (!spec) {
      if (byText.size >= 64) byText.clear();
      spec = wordSpec(text, o);
      byText.set(text, spec);
    }
    return spec;
  }

  function wordSprite(text, o) {
    const spec = Object.isFrozen(o) ? stableSpec(text, o) : wordSpec(text, o);
    let sprite = sprites.get(spec.key);
    if (sprite !== undefined) {
      // Most recently used last: the oldest word is the one that goes when the table is full.
      sprites.delete(spec.key);
      sprites.set(spec.key, sprite);
      return sprite;
    }
    sprite = rasteriseWord(text, spec, WORD_SHADOWS[spec.shadow]);
    sprites.set(spec.key, sprite);
    if (sprites.size > SPRITE_MAX) {
      const oldestKey = sprites.keys().next().value;
      const oldest = sprites.get(oldestKey);
      sprites.delete(oldestKey);
      if (oldest && oldest.g) spareSprite = oldest.g;
    }
    return sprite;
  }

  /** Width of a word as inkText draws it (its advance), from the word's sprite: no measure on this canvas. */
  function textWidth(text, o = {}) {
    if (!text) return 0;
    const sprite = wordSprite(String(text), o);
    return sprite ? sprite.advance : String(text).length * (o.size || 12) * 0.6;
  }

  /**
   * One word at (x, y) in CSS px, aligned left/center/right on its advance, from its sprite.
   * `shadow` is 'ink' (default), 'soft', 'glow' or 'none'; `tracking` is in em; `alpha` multiplies
   * the context's alpha. Returns the word's advance.
   */
  function inkText(context, text, x, y, o = {}) {
    if (!context || !text) return 0;
    const word = String(text);
    const sprite = wordSprite(word, o);
    const alpha = o.alpha == null ? 1 : o.alpha;
    const align = o.align || 'left';
    if (!sprite) {
      // No detached canvas on this host: draw the passes straight onto the context.
      const spec = wordSpec(word, o);
      context.save();
      context.globalAlpha *= alpha;
      applyWordStyle(context, spec);
      context.textAlign = align;
      paintWordPasses(context, word, spec.fill, WORD_SHADOWS[spec.shadow].passes, x, y);
      context.restore();
      return 0;
    }
    const ox = align === 'center' ? x - sprite.advance / 2 : align === 'right' ? x - sprite.advance : x;
    // Snapped to whole device pixels, so the sprite's pixels land 1:1 and the word stays sharp.
    const left = Math.round((ox + sprite.L) * dpr) / dpr;
    const top = Math.round((y + sprite.T) * dpr) / dpr;
    if (alpha !== 1) {
      const before = context.globalAlpha;
      context.globalAlpha = before * alpha;
      context.drawImage(sprite.canvas, left, top, sprite.w, sprite.h);
      context.globalAlpha = before;
    } else {
      context.drawImage(sprite.canvas, left, top, sprite.w, sprite.h);
    }
    return sprite.advance;
  }

  /** Snap a CSS-px coordinate to this canvas's device pixels. */
  function snap(v) {
    return Math.round(v * dpr) / dpr;
  }

  function clear() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  // Resolve the Deckplate scale (viewport units) and inherited ink on mount and
  // actual changes only. A settings pass can change several tokens together.
  let destroyed = false;
  let pending = false;
  function paletteChanged() {
    if (pending || destroyed) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (!destroyed) refreshPalette();
    });
  }
  function onResize() {
    resize();
    paletteChanged();
  }
  const win = document.defaultView || globalThis.window;
  const root = document.documentElement;
  const unwatch = watchPalette(root, paletteChanged);
  // kit/temperature.js changes --k-signal via this one theme attribute.
  const theme = root && win?.MutationObserver ? new win.MutationObserver(paletteChanged) : null;
  theme?.observe(root, { attributes: true, attributeFilter: ['data-k-temp'] });
  win?.addEventListener?.('resize', onResize);
  const sheets = ['sf-deckplate-style', 'sf-hud-style'].map(id => document.getElementById?.(id));
  for (const sheet of sheets) sheet?.addEventListener?.('load', paletteChanged);
  resize();
  refreshPalette();

  return {
    el: canvas,
    colors,
    begin,
    clear,
    font,
    inkText,
    textWidth,
    snap,
    stamp,
    get width() { return width; },
    get height() { return height; },
    destroy() {
      destroyed = true;
      unwatch();
      theme?.disconnect();
      win?.removeEventListener?.('resize', onResize);
      for (const sheet of sheets) sheet?.removeEventListener?.('load', paletteChanged);
      if (fonts) fonts.removeEventListener('loadingdone', clearSprites);
      clearSprites();
      if (probe && probe.parentNode) probe.parentNode.removeChild(probe);
      probe = null;
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
  };
}

function styleValue(el, prop) {
  return el && el.style ? (el.style[prop] || '') : '';
}

function displayVisible(el, className = 'visible') {
  if (!el) return false;
  if (styleValue(el, 'display') === 'none' || el.hidden) return false;
  return className ? !!(el.classList && el.classList.contains(className)) : true;
}

function hudPosition(el, lagEl = null) {
  if (!el) return null;
  let x = Number.isFinite(el._sfHudTx) ? el._sfHudTx / 10 : NaN;
  let y = Number.isFinite(el._sfHudTy) ? el._sfHudTy / 10 : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    const m = /translate3d\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/.exec(styleValue(el, 'transform') || el._sfHudTransform || '');
    if (m) { x = Number(m[1]); y = Number(m[2]); }
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (lagEl) {
    if (Number.isFinite(lagEl._sfLagQx)) x += lagEl._sfLagQx / 100;
    if (Number.isFinite(lagEl._sfLagQy)) y += lagEl._sfLagQy / 100;
  }
  return { x, y, rotateDeg: Number.isFinite(el._sfHudTr) ? el._sfHudTr / 10 : 0 };
}

function parseScale(transform, fallback = 1) {
  const m = /scale\(\s*(-?[\d.]+)/.exec(transform || '');
  return m ? Number(m[1]) : fallback;
}

function line(ctx, x0, y0, x1, y1, color, width = 1, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

function tracePoly(ctx, points, scale = 1, close = true) {
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x * scale, y * scale);
    else ctx.lineTo(x * scale, y * scale);
  });
  if (close) ctx.closePath();
}

function fillStrokeCurrent(ctx, color, fillAlpha, width) {
  if (fillAlpha > 0) {
    ctx.save();
    ctx.globalAlpha *= fillAlpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function drawTextPlate(ctx, layer, text, x, y, tint) {
  if (!text) return;
  const size = layer.colors.dataSize || HUD_TEXT_FLOOR_PX;
  const w = Math.ceil(layer.textWidth(text, { fill: tint, size, weight: 700 })) + 10;
  const h = Math.round(size * 1.2) + 4;
  ctx.save();
  const left = x - w / 2;
  const top = y - h / 2;
  ctx.fillStyle = 'rgba(8,10,14,.72)';
  ctx.strokeStyle = tint;
  ctx.lineWidth = 1;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath(); ctx.roundRect(left, top, w, h, 3); ctx.fill(); ctx.stroke();
  } else {
    ctx.fillRect(left, top, w, h); ctx.strokeRect(left, top, w, h);
  }
  ctx.restore();
  layer.inkText(ctx, text, x, y + .5, { fill: tint, size, align: 'center' });
}

function drawThreatRing(ctx, layer, ring, w, h) {
  if (!ring || typeof document === 'undefined' || !document.body || !document.body.classList.contains('sf-flight-cursor')) return;
  const { threat, tether, load } = ring;
  const tetherOn = tether === 'ready' || tether === 'latched' || tether === 'strain';
  if (threat !== 'near' && !tetherOn) return;
  const size = Math.max(220, Math.min(420, Math.min(w, h) * .30));
  const scale = size / 120;
  const cx = w / 2;
  const cy = h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgb(232 226 212 / .09)';
  ctx.lineWidth = .6 * scale;
  ctx.beginPath(); ctx.arc(0, 0, 48 * scale, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgb(232 226 212 / .24)';
  ctx.lineWidth = .8 * scale;
  for (const [x0, y0, x1, y1] of [[0, -51, 0, -45], [51, 0, 45, 0], [0, 51, 0, 45], [-51, 0, -45, 0]]) {
    ctx.beginPath(); ctx.moveTo(x0 * scale, y0 * scale); ctx.lineTo(x1 * scale, y1 * scale); ctx.stroke();
  }
  if (tetherOn) {
    const a0 = Math.PI / 2 - .7;
    const a1 = Math.PI / 2 + .7;
    ctx.strokeStyle = tether === 'ready' ? 'rgb(242 185 80 / .35)' : 'rgb(232 226 212 / .14)';
    ctx.lineWidth = 1.1 * scale;
    ctx.beginPath(); ctx.arc(0, 0, 48 * scale, a0, a1); ctx.stroke();
    if (load > 0) {
      ctx.save();
      ctx.shadowColor = tether === 'strain' ? layer.colors.dangerBloom : layer.colors.lampBloom;
      ctx.shadowBlur = 4 * scale;
      ctx.strokeStyle = tether === 'strain' ? layer.colors.danger : layer.colors.lamp;
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath(); ctx.arc(0, 0, 48 * scale, a0, a0 + (a1 - a0) * load); ctx.stroke();
      ctx.restore();
    }
  }
  if (threat === 'near') {
    ctx.save();
    ctx.shadowColor = 'rgb(255 80 56 / .6)';
    ctx.shadowBlur = 4 * scale;
    ctx.strokeStyle = layer.colors.danger;
    ctx.lineWidth = 1.6 * scale;
    for (let i = 0; i < ring.count; i++) {
      const arc = ring.arcs[i];
      ctx.beginPath(); ctx.arc(0, 0, 48 * scale, arc.start, arc.end); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

const CONTACT_MARK_SHAPES = {
  triangle: [[7, 2.6], [11.8, 11], [2.2, 11]],
  square: [[3, 3], [11, 3], [11, 11], [3, 11]],
  diamond: [[7, 1.8], [12.2, 7], [7, 12.2], [1.8, 7]],
};

/** One contact mark in the radar's IFF shapes, centred on (x, y) in CSS px.  */
export function paintContactMark(ctx, layer, x, y, relation = 'neutral', shape = 'square', variant = '') {
  const color = relation === 'hostile' ? layer.colors.hostile : relation === 'friendly' ? layer.colors.friendly : layer.colors.neutral;
  // Baking the layers together equals painting them one by one only over an opaque-alpha context.
  if (layer.stamp && ctx.globalAlpha === 1
    && layer.stamp(ctx, `mark|${relation}|${shape}|${variant}|${color}|${layer.colors.void}`, x, y, 20,
      drawContactShape, layer.colors.void, color, relation, `${shape}|${variant}`)) return;
  ctx.save();
  ctx.translate(x, y);
  drawContactShape(ctx, layer.colors.void, color, relation, `${shape}|${variant}`);
  ctx.restore();
}

function drawContactShape(ctx, backing, color, relation, form) {
  const [shape, variant] = form.split('|');
  const s = 22 / 14; // one size step over the old 17 px: the far marks held no read on a bright floor
  const shapes = CONTACT_MARK_SHAPES;
  ctx.save();
  ctx.scale(s, s);
  ctx.translate(-7, -7);
  ctx.globalAlpha *= .88;
  if (relation !== 'neutral') {
    ctx.shadowColor = color;
    ctx.shadowBlur = relation === 'hostile' ? 2.4 : 2.2;
  }
  tracePoly(ctx, shapes[shape] || shapes.square, 1);
  ctx.fillStyle = backing;
  ctx.strokeStyle = backing;
  ctx.lineWidth = 4.2;
  ctx.globalAlpha *= .9;
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha /= .9;
  ctx.shadowBlur = 0;
  if (variant === 'down') ctx.setLineDash([2, 2]);
  tracePoly(ctx, shapes[shape] || shapes.square, 1);
  fillStrokeCurrent(ctx, color, variant === 'down' ? .07 : relation === 'hostile' ? .3 : .16, 1.6);
  ctx.setLineDash([]);
  if (variant === 'on-you') {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(7, 7, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawTargetBars(ctx, layer, bars) {
  if (!bars?.visible) return;
  const x = bars.x - bars.width * .5;
  const y = bars.y;
  if (bars.shield > 0) line(ctx, x, y - 4, x + bars.shield, y - 4, layer.colors.phos, 2.5, .95);
  if (bars.armor > 0) line(ctx, x, y, x + bars.armor, y, layer.colors.bone38, 1.25, .85);
  if (bars.hull > 0) line(ctx, x, y + 4, x + bars.hull, y + 4, layer.colors.ink, 2, .9);
}

function drawGravityMark(ctx, layer, pos, now, reduced) {
  if (!pos.visible) return;
  const phase = reduced ? .72 : ((now / 900) % 1);
  const scale = reduced ? .95 : 1.18 - .40 * phase;
  const alpha = reduced ? .9 : .48 + .52 * phase;
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(Math.PI / 4);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = layer.colors.paper;
  ctx.lineWidth = 2;
  ctx.strokeRect(-17, -17, 34, 34);
  ctx.restore();
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = layer.colors.paper;
  ctx.fillRect(-3, -3, 6, 6);
  ctx.restore();
  layer.inkText(ctx, 'GRAVITY MARK', pos.x, pos.y + 31, { fill: layer.colors.paper, size: layer.colors.dataSize || HUD_TEXT_FLOOR_PX, align: 'center', weight: 400, family: layer.colors.readFont });
}

function drawMomentumSink(ctx, layer, rec) {
  if (!rec.visible) return;
  const color = rec.hostile ? layer.colors.hostile : layer.colors.amber;
  const { x, y } = rec;
  line(ctx, x - 24, y - 24, x - 24, y + 24, layer.colors.hair, 1);
  line(ctx, x + 24, y - 24, x + 24, y + 24, color, 3);
  line(ctx, x - 17, y - 17, x + 17, y - 17, color, 2);
  line(ctx, x - 17, y + 17, x + 17, y + 17, color, 2);
  line(ctx, x - 13, y, x + 13, y, color, 1);
  line(ctx, x - 13, y, x - 8, y - 5, color, 1);
  line(ctx, x - 13, y, x - 8, y + 5, color, 1);
  line(ctx, x + 13, y, x + 8, y - 5, color, 1);
  line(ctx, x + 13, y, x + 8, y + 5, color, 1);
  layer.inkText(ctx, rec.label, x, y + 36, { fill: color, size: layer.colors.dataSize || HUD_TEXT_FLOOR_PX, align: 'center', weight: 400, family: layer.colors.readFont });
}

function drawAimTag(ctx, layer, el, textEl) {
  if (!displayVisible(el)) return;
  const pos = hudPosition(el);
  if (!pos) return;
  const text = (textEl && textEl.textContent) || 'GUNS';
  const color = layer.colors.lamp;
  const size = layer.colors.dataSize || HUD_TEXT_FLOOR_PX;
  const word = { fill: color, size, align: 'left', weight: 400, tracking: .08 };
  const tw = layer.textWidth(text, word);
  const total = 16 + 6 + tw;
  const x0 = pos.x - total / 2;
  const y = pos.y + Math.max(5, size * .6); // the DOM tag centred mark and word on one text line
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + 9.5, y); ctx.stroke();
  ctx.save();
  tracePoly(ctx, [[x0 + 9.5, y], [x0 + 12.5, y - 3], [x0 + 15.5, y], [x0 + 12.5, y + 3]], 1);
  ctx.globalAlpha *= .4; ctx.fill();
  ctx.globalAlpha /= .4; ctx.stroke();
  ctx.restore();
  ctx.restore();
  layer.inkText(ctx, text, x0 + 22, y, word);
}

function drawLockDiamond(ctx, layer, el, now, reduced) {
  if (!displayVisible(el)) return;
  const inner = el.firstElementChild;
  const pos = hudPosition(el, inner);
  if (!pos) return;
  const shape = el.getAttribute('data-shape') || 'bracket-hostile';
  const stage = el.getAttribute('data-stage') || '';
  const lockedTgt = !!(el.classList && el.classList.contains('locked-tgt'));
  const color = lockedTgt ? layer.colors.red : stage === 'locked' ? layer.colors.lamp : stage === 'tracking' ? layer.colors.phos : layer.colors.bone62;
  let scale = 1;
  if (!reduced && stage !== 'locked' && stage !== 'tracking') scale = .98 + .06 * Math.sin(now * Math.PI / 500);
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.scale(scale, scale);
  if (shape === 'bracket-friendly') ctx.rotate(Math.PI / 4);
  ctx.translate(-14, -14);
  ctx.strokeStyle = color;
  ctx.lineWidth = lockedTgt ? 1.8 : 1.6;
  ctx.lineJoin = 'round';
  const fillFirst = (points) => {
    tracePoly(ctx, points, 1);
    ctx.save(); ctx.globalAlpha *= lockedTgt ? .18 : .2; ctx.fillStyle = color; ctx.fill(); ctx.restore();
    ctx.stroke();
  };
  if (shape === 'bracket-friendly') {
    fillFirst([[14, 4], [22.66, 9], [22.66, 19], [14, 24], [5.34, 19], [5.34, 9]]);
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of [[14, 10.2, 14, 5.4], [17.29, 12.1, 21.45, 9.7], [17.29, 15.9, 21.45, 18.3], [14, 17.8, 14, 22.6], [10.71, 15.9, 6.55, 18.3], [10.71, 12.1, 6.55, 9.7]]) {
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    ctx.stroke();
    tracePoly(ctx, [[19.4, 14], [16.7, 18.68], [11.3, 18.68], [8.6, 14], [11.3, 9.32], [16.7, 9.32]], 1);
    ctx.stroke();
  } else if (shape === 'bracket-cargo') {
    fillFirst([[14, 4], [24, 14], [14, 24], [4, 14]]);
    tracePoly(ctx, [[6.93, 6.93], [21.07, 6.93], [21.07, 21.07], [6.93, 21.07]], 1); ctx.stroke();
    tracePoly(ctx, [[14, 8.5], [19.5, 14], [14, 19.5], [8.5, 14]], 1); ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(14, 4); ctx.lineTo(5.34, 19); ctx.lineTo(22.66, 19); ctx.closePath();
    ctx.moveTo(14, 24); ctx.lineTo(22.66, 9); ctx.lineTo(5.34, 9); ctx.closePath();
    ctx.save(); ctx.globalAlpha *= lockedTgt ? .18 : .2; ctx.fillStyle = color; ctx.fill(); ctx.restore();
    ctx.stroke();
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of [[3.5, 8.5, 3.5, 3.5], [3.5, 3.5, 8.5, 3.5], [19.5, 3.5, 24.5, 3.5], [24.5, 3.5, 24.5, 8.5], [24.5, 19.5, 24.5, 24.5], [24.5, 24.5, 19.5, 24.5], [8.5, 24.5, 3.5, 24.5], [3.5, 24.5, 3.5, 19.5]]) {
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawProTick(ctx, layer, pos) {
  if (!(pos?.opacity > .01)) return;
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(pos.rotateDeg * Math.PI / 180);
  ctx.globalAlpha *= pos.opacity;
  for (const [width, alpha] of [[6, .24], [2, 1]]) {
    ctx.strokeStyle = layer.colors.phos;
    ctx.lineWidth = width;
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.moveTo(-3, -6); ctx.lineTo(4, 0); ctx.lineTo(-3, 6);
    ctx.stroke();
    ctx.globalAlpha /= alpha;
  }
  ctx.restore();
}

function drawLockRing(ctx, layer, source) {
  const el = source.lockRing;
  if (!displayVisible(el, 'active')) return;
  const inner = el.firstElementChild;
  const x = layer.width / 2 + (inner && Number.isFinite(inner._sfLagQx) ? inner._sfLagQx / 100 : 0);
  const y = layer.height / 2 + (inner && Number.isFinite(inner._sfLagQy) ? inner._sfLagQy / 100 : 0);
  const stage = el.getAttribute('data-stage') || '';
  const color = stage === 'locked' || (el.classList && el.classList.contains('locked')) ? layer.colors.lamp
    : stage === 'tracking' ? layer.colors.phos
    : stage === 'acquiring' ? layer.colors.lampDim : layer.colors.bone62;
  const scale = parseScale(styleValue(source.lockBrackets, 'transform'), 1.4);
  ctx.save();
  ctx.translate(x, y);
  const u = (v) => v - 36;
  ctx.strokeStyle = layer.colors.hair;
  ctx.lineWidth = 1;
  ctx.setLineDash([2.2, 2.25]);
  line(ctx, u(15), u(64), u(57), u(64), layer.colors.hair, 1);
  ctx.setLineDash([]);
  line(ctx, u(15), u(64), u(57), u(64), layer.colors.hair, stage === 'locked' ? 6 : 2, stage === 'locked' ? .24 : 1);
  const offset = Number.parseFloat(source.lockFill && source.lockFill.getAttribute('stroke-dashoffset'));
  const progress = Number.isFinite(offset) ? Math.max(0, Math.min(1, 1 - offset / 42)) : 0;
  if (progress > 0) line(ctx, u(15), u(64), u(15 + 42 * progress), u(64), stage === 'tracking' ? layer.colors.phos : stage === 'locked' ? layer.colors.lamp : layer.colors.bone38, 3);
  tracePoly(ctx, [[0, -5], [5, 0], [0, 5], [-5, 0]], 1);
  if (stage === 'locked') {
    ctx.fillStyle = layer.colors.lampHot;
    ctx.fill();
  }
  ctx.strokeStyle = stage === 'locked' ? layer.colors.lamp : layer.colors.bone38;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.save();
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = stage === 'locked' ? 2.5 : 2;
  ctx.beginPath();
  for (const [x0, y0, x1, y1, x2, y2] of [
    [13, 24, 13, 13, 24, 13], [48, 13, 59, 13, 59, 24],
    [59, 48, 59, 59, 48, 59], [24, 59, 13, 59, 13, 48],
  ]) {
    ctx.moveTo(x0 - 36, y0 - 36); ctx.lineTo(x1 - 36, y1 - 36); ctx.lineTo(x2 - 36, y2 - 36);
  }
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  const text = source.lockLabel && source.lockLabel.textContent;
  if (text) layer.inkText(ctx, text, x, y + 39, { fill: stage === 'tracking' ? layer.colors.phos : stage === 'locked' ? layer.colors.lampHot : layer.colors.bone62, size: layer.colors.dataSize || HUD_TEXT_FLOOR_PX, align: 'center', weight: stage === 'locked' ? 700 : 400, family: layer.colors.readFont });
}

// ---------------------------------------------------------------------------------------------
// Lean presentation (track D, step D3): world-anchored marks that used to live in their own DOM
// layers draw here from plain records, in the same pass as every other flight marker. Each drawer
// reproduces the CSS its layer wore (hudStyles.js threat-halo block, floatingText.js .sf-fp--far,
// masslineHud.js MASSLINE_HUD_CSS + the #hud overrides); the producers keep every non-paint side
// effect and only stop writing elements.
// ---------------------------------------------------------------------------------------------

function cubicBezierEase(x1, y1, x2, y2) {
  // CSS timing function solve (x -> y) for a monotone bezier; a few Newton steps are exact enough
  // for a pulse that lasts under a second.
  const ax = 3 * x1 - 3 * x2 + 1, bx = 3 * x2 - 6 * x1, cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1, by = 3 * y2 - 6 * y1, cy = 3 * y1;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const fx = ((ax * t + bx) * t + cx) * t - x;
      const dx = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(fx) < 1e-5 || Math.abs(dx) < 1e-6) break;
      t -= fx / dx;
    }
    return ((ay * t + by) * t + cy) * t;
  };
}
const EASE_OUT = cubicBezierEase(0, 0, .58, 1);

// sf-threat-halo-telegraph: 0.5 s, steps(2, end) over the .68 -> 1 -> .68 keyframes.
const HALO_BLINK_STEPS = [.68, .84, 1, .84];
export function haloBlinkOpacity(now) {
  const t = ((now % 500) + 500) % 500;
  return HALO_BLINK_STEPS[Math.min(3, Math.floor(t / 125))];
}

// sf-threat-halo-hunt: 0.9 s ease-out, scale 1.5 -> 1.14 (55%) -> 1, opacity 1 -> 1 -> .9; the
// one-shot ends back at scale 1, opacity 1.
export function haloHuntPulse(now, startedAt) {
  if (!(startedAt > 0)) return null;
  const t = (now - startedAt) / 900;
  if (!(t >= 0) || t >= 1) return null;
  if (t < .55) {
    const k = EASE_OUT(t / .55);
    return { scale: 1.5 + (1.14 - 1.5) * k, alpha: 1 };
  }
  const k = EASE_OUT((t - .55) / .45);
  return { scale: 1.14 + (1 - 1.14) * k, alpha: 1 + (.9 - 1) * k };
}

function strokeSvgPolyline(ctx, points, close = false) {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    if (i === 0) ctx.moveTo(points[i], points[i + 1]);
    else ctx.lineTo(points[i], points[i + 1]);
  }
  if (close) ctx.closePath();
}

const ATTACKER_PLATE = [12, 3, 21, 15, 17, 15, 12, 8.5, 7, 15, 3, 15];
const ATTACKER_STROKE = [4, 14.5, 12, 4.5, 20, 14.5];
const ATTACKER_INNER = [7.5, 18.2, 12, 12.6, 16.5, 18.2];
const MISSILE_PLATE = [3, 5.4, 11, 13.4, 19, 5.4, 20.6, 7, 11, 16.6, 1.4, 7];
const MISSILE_OUTER = [3, 5, 11, 13, 19, 5];
const MISSILE_INNER = [5, 11, 11, 17, 17, 11];
const EDGE_TURN = { top: 0, right: Math.PI / 2, bottom: Math.PI, left: -Math.PI / 2 };
const HALO_TAG_H = 20;

function haloTagBox(rec, w) {
  const { x, y } = rec;
  const side = rec.tagSide || 'in';
  const edge = rec.edge || 'top';
  if (side === 'after') return [x + 17, y - HALO_TAG_H / 2];
  if (side === 'before') return [x - 17 - w, y - HALO_TAG_H / 2];
  if (side === 'in-after' || side === 'in-before') {
    const left = side === 'in-after' ? x - 13 : x + 13 - w;
    return [left, edge === 'bottom' ? y - 15 - HALO_TAG_H : y + 15];
  }
  if (edge === 'bottom') return [x - w / 2, y - 15 - HALO_TAG_H];
  if (edge === 'left') return [x + 17, y - HALO_TAG_H / 2];
  if (edge === 'right') return [x - 17 - w, y - HALO_TAG_H / 2];
  return [x - w / 2, y + 15];
}

const haloTagStyles = new WeakMap();
function drawHaloTag(ctx, layer, rec) {
  const kind = rec.tagKind;
  const c = layer.colors;
  const size = 12 * (c.textScale || 1);
  const family = c.faceRead || c.readFont;
  let kindWord = haloTagStyles.get(layer);
  if (!kindWord || kindWord.fill !== c.red || kindWord.size !== size || kindWord.family !== family) {
    kindWord = Object.freeze({ fill: c.red, size, weight: 700, family, tracking: .01, shadow: 'soft' });
    haloTagStyles.set(layer, kindWord);
  }
  const w = Math.ceil(16 + layer.textWidth(kind, kindWord));
  const box = haloTagBox(rec, w);
  const left = layer.snap(box[0]);
  const top = layer.snap(box[1]);
  // the one label plate (hudStyles.js --sf-label-plate-*): dark, rounded, a hairline edge
  ctx.save();
  ctx.fillStyle = 'rgb(6 8 12 / .86)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(left, top, w, HALO_TAG_H, 10);
  else ctx.rect(left, top, w, HALO_TAG_H);
  ctx.fill();
  ctx.strokeStyle = 'rgb(255 255 255 / .14)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  const mid = top + HALO_TAG_H / 2;
  if (kind) layer.inkText(ctx, kind, left + 8, mid, kindWord);
}

function drawHaloArcRecord(ctx, layer, rec, now, reduced) {
  const c = layer.colors;
  // The telegraph/boost strobe is a CSS animation and so beat the slot's inline opacity; reduced
  // motion and reduced flash stop it and the inline value shows.
  // A solid tell (Swarm wind-up or boss cast) never blinks: full alpha while it runs.
  const alpha = rec.solidTell ? 1 : (!reduced && (rec.telegraph || rec.boost) ? haloBlinkOpacity(now) : rec.opacity);
  const color = rec.color || c.red;
  ctx.save();
  ctx.globalAlpha *= alpha;
  const hunt = reduced ? null : haloHuntPulse(now, rec.huntAt);
  ctx.save();
  ctx.translate(rec.x, rec.y);
  if (hunt) {
    ctx.scale(hunt.scale, hunt.scale);
    ctx.globalAlpha *= hunt.alpha;
  }
  ctx.rotate((rec.deg || 0) * Math.PI / 180);
  let sizeBoost = 1;
  if (rec.solidTell) {
    // Grows to 1.4x over 80 ms from when the tell turned solid, then holds; reduced motion
    // takes the full size at once. It drops back the moment the tell ends (no solidTell).
    const grown = reduced ? 1.4 : 1 + 0.4 * Math.min(1, Math.max(0, (now - (rec.tellAt || now)) / 80));
    sizeBoost *= grown;
  }
  if (rec.boss) sizeBoost *= 1.5;
  const scale = ((rec.arrowPx || 24) / 24) * sizeBoost;
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.translate(-12, -12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokeSvgPolyline(ctx, ATTACKER_PLATE, true);
  ctx.save(); ctx.globalAlpha *= rec.solidTell ? 1 : .32; ctx.fillStyle = color; ctx.fill(); ctx.restore();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  strokeSvgPolyline(ctx, ATTACKER_STROKE); ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.globalAlpha *= .8;
  strokeSvgPolyline(ctx, ATTACKER_INNER); ctx.stroke();
  ctx.restore();
  if (rec.mines > 0) {
    layer.inkText(ctx, String(rec.mines), rec.x, rec.y, {
      fill: c.red, size: 12, weight: 520, family: c.faceNumeral || c.dataFont, stretch: 'semi-condensed', align: 'center', shadow: 'none',
    });
  }
  if (rec.tagShow) drawHaloTag(ctx, layer, rec);
  ctx.restore();
}

function drawHaloMissileRecord(ctx, layer, rec, now, reduced) {
  const c = layer.colors;
  const color = c.signal;
  ctx.save();
  ctx.globalAlpha *= reduced ? .92 : haloBlinkOpacity(now);
  ctx.save();
  ctx.translate(rec.x, rec.y);
  ctx.save();
  ctx.rotate(EDGE_TURN[rec.edge] || 0);
  ctx.translate(-11, -11);
  if (rec.cm === 'cooling') ctx.globalAlpha *= .45;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokeSvgPolyline(ctx, MISSILE_PLATE, true);
  ctx.save(); ctx.globalAlpha *= .18; ctx.fillStyle = color; ctx.fill(); ctx.restore();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  strokeSvgPolyline(ctx, MISSILE_OUTER); ctx.stroke();
  strokeSvgPolyline(ctx, MISSILE_INNER); ctx.stroke();
  ctx.restore();
  if (rec.cm) {
    const r = 13;
    const frac = Math.max(0, Math.min(1, Number(rec.cmFrac) || 0));
    ctx.strokeStyle = color;
    ctx.save(); ctx.globalAlpha *= .18; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    if (frac > 0) {
      const a0 = -Math.PI / 2;
      const a1 = a0 + Math.PI * 2 * frac;
      ctx.lineCap = 'round';
      ctx.save(); ctx.globalAlpha *= .22; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke(); ctx.restore();
      ctx.save(); ctx.globalAlpha *= .8; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke(); ctx.restore();
    }
  }
  ctx.restore();
  if (rec.cm === 'effect' && rec.cmLabel) {
    const horizontal = rec.edge === 'top' || rec.edge === 'bottom';
    let tx = rec.x;
    let ty = rec.y;
    let align;
    let baseline;
    if (horizontal) {
      align = rec.cmTowardCenter ? 'right' : 'left';
      baseline = 'middle';
      tx += rec.cmTowardCenter ? -15 : 15;
    } else {
      // A side-edge glyph sits 25 px in, so a centred wide word would paint past the screen edge.
      // Anchor it to the glyph's inner side, matching the DOM path's label anchoring.
      align = rec.edge === 'left' ? 'left' : rec.edge === 'right' ? 'right' : 'center';
      baseline = rec.cmTowardCenter ? 'bottom' : 'top';
      ty += rec.cmTowardCenter ? -15 : 15;
    }
    // INK_SHADOW: '0 1px 2px #000, 0 0 7px rgba(0,0,0,.9)' — two shadow passes under the word.
    layer.inkText(ctx, rec.cmLabel, tx, ty, {
      fill: color, size: 12, weight: 400, family: c.readFont, tracking: .08, align, baseline, shadow: 'glow',
    });
  }
  ctx.restore();
}

// The same cut-corner Scrap chip as the Swarm purse, centred on its canvas origin.
const SCRAP_RIM = [[-4,-7],[4,-7],[7,-4],[7,4],[4,7],[-4,7],[-7,4],[-7,-4]];
/**
 * The light swarm's pressure on one stretch of the frame's edge: a dark red plate, thicker and brighter the
 * more bodies and the closer they are, with one bright seam on its inner side.
 */
function drawCrowdBand(ctx, layer, rec) {
  const red = layer.colors.red;
  const x = layer.snap(rec.x), y = layer.snap(rec.y);
  const w = Math.round(rec.w), h = Math.round(rec.h);
  ctx.save();
  ctx.fillStyle = red;
  ctx.globalAlpha *= .12 + .38 * rec.strength;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.fillStyle = red;
  ctx.globalAlpha *= .4 + .6 * rec.strength;
  if (rec.edge === 'left') ctx.fillRect(x + w - 1.5, y, 1.5, h);
  else if (rec.edge === 'right') ctx.fillRect(x, y, 1.5, h);
  else if (rec.edge === 'top') ctx.fillRect(x, y + h - 1.5, w, 1.5);
  else ctx.fillRect(x, y, w, 1.5);
  ctx.restore();
}

/** The off-screen threat halo, from threatHalo.js lean records. */
export function drawThreatHaloRecords(ctx, layer, halo, now, reduced) {
  if (!halo || !halo.visible) return;
  // Under the arrows. Optional: hosts that build their own records carry no crowd.
  if (halo.band) for (const rec of halo.band) if (rec.show) drawCrowdBand(ctx, layer, rec);
  if (halo.groups) for (const rec of halo.groups) if (rec.show) drawHaloArcRecord(ctx, layer, rec, now, reduced);
  if (halo.imminent) for (const rec of halo.imminent) if (rec.show) drawHaloArcRecord(ctx, layer, rec, now, reduced);
  for (let i = 0; i < halo.hostileCount; i++) {
    const rec = halo.hostiles[i];
    if (rec && rec.show) drawHaloArcRecord(ctx, layer, rec, now, reduced);
  }
  for (let i = 0; i < halo.missileCount; i++) {
    const rec = halo.missiles[i];
    if (rec && rec.show) drawHaloMissileRecord(ctx, layer, rec, now, reduced);
  }
  if (halo.price) {
    const x = Math.round(halo.priceX), y = Math.round(halo.priceY);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = layer.colors.void;
    ctx.fillRect(-30, -11, 60, 22);
    ctx.fillStyle = layer.colors.lamp;
    const dx = halo.priceEdge === 'left' ? -1 : halo.priceEdge === 'right' ? 1 : 0;
    const dy = halo.priceEdge === 'top' ? -1 : halo.priceEdge === 'bottom' ? 1 : 0;
    ctx.beginPath();
    ctx.moveTo(dx * 37, dy * 18);
    ctx.lineTo(dx * 30 - dy * 7, dy * 11 + dx * 7);
    ctx.lineTo(dx * 30 + dy * 7, dy * 11 - dx * 7);
    ctx.fill();
    ctx.translate(-18, 0);
    tracePoly(ctx, SCRAP_RIM);
    ctx.fillStyle = '#ff6a2b';
    ctx.fill();
    fillStrokeCurrent(ctx, layer.colors.lampHot, 0, 1);
    tracePoly(ctx, SCRAP_RIM, .64);
    fillStrokeCurrent(ctx, '#18100a', 0, 1);
    ctx.fillStyle = '#120b07';
    ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();
    layer.inkText(ctx, String(halo.price), x + 9, y, {
      fill: layer.colors.lampHot, family: '"SpaceFace Stencil", sans-serif', size: 14, weight: 800, align: 'center', shadow: 'none',
    });
  }
}

/** Far Foundry floor pads: the 8 px lit till dot (.sf-fp--far), from floatingText.js lean records. */
export function drawFloorPadDots(ctx, layer, pads) {
  if (!pads || !(pads.count > 0)) return;
  const lamp = layer.colors.lamp;
  for (let i = 0; i < pads.count; i++) {
    const dot = pads.dots[i];
    if (!dot) continue;
    const x = Math.round(dot.x);
    const y = Math.round(dot.y);
    if (layer.stamp && ctx.globalAlpha === 1
      && layer.stamp(ctx, `pad|${lamp}|${!!dot.denied}`, x, y, 24, drawPadDot, lamp, !!dot.denied)) continue;
    ctx.save();
    ctx.translate(x, y);
    drawPadDot(ctx, lamp, !!dot.denied);
    ctx.restore();
  }
}

function drawPadDot(ctx, lamp, denied) {
  ctx.save();
  ctx.globalAlpha *= .85;
  // box-shadow 0 0 0 1px rgb(0 0 0 / .45), 0 2px 8px rgb(0 0 0 / .5)
  ctx.save();
  ctx.shadowColor = 'rgb(0 0 0 / .5)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
  ctx.fillStyle = 'rgb(0 0 0 / .45)';
  ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = lamp;
  ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = denied ? 'rgb(255 92 92 / .6)' : 'rgb(0 0 0 / .55)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

/**
 * The Massline's lean world-mark record (one Massline HUD per page): masslineHud.js writes it on
 * its own update cadence, the HUD's canvas pass paints it every frame. World points stay in world
 * units so the ghost, ink and corner ticks follow the camera between Massline updates; the cut and
 * snag glyphs carry the screen seat their DOM words were written at.
 */
export const masslineMarkRecord = {
  active: false,
  reducedMotion: false,
  ghost: { show: false, hot: false, count: 0, points: [] },
  threat: { show: false, x: 0, y: 0, fromX: 0, fromY: 0, movedAt: 0, offscreen: false },
  snag: { show: false, x: 0, y: 0, fromX: 0, fromY: 0, movedAt: 0, offscreen: false },
  cloak: { show: false, x: 0, y: 0, z: 0, radius: 0 },
  orbit: { show: false, x: 0, y: 0, z: 0, radius: 0 },
};

const ML_PROJECT_WORLD = { x: 0, y: 0, z: 0 };
const ML_PROJECT_SCREEN = { x: 0, y: 0, onScreen: false };
function mlProject(project, x, z, y = 0) {
  ML_PROJECT_WORLD.x = x; ML_PROJECT_WORLD.y = y; ML_PROJECT_WORLD.z = z;
  const s = project(ML_PROJECT_WORLD, ML_PROJECT_SCREEN);
  return s && Number.isFinite(s.x) && Number.isFinite(s.y) ? s : null;
}

function strokeWorldPath(ctx, project, points, count = points ? points.length : 0) {
  let n = 0;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const s = mlProject(project, p.x, p.z, p.y);
    if (!s) continue;
    const x = Math.round(s.x * 10) / 10;
    const y = Math.round(s.y * 10) / 10;
    if (n === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    n += 1;
  }
  if (n >= 2) ctx.stroke();
  return n;
}

function cornerTicks(ctx, project, camera, ring, color, width, alpha) {
  const center = mlProject(project, ring.x, ring.z, ring.y);
  if (!center) return;
  const cx = center.x, cy = center.y;
  const edge = projectHullRim(camera, project, null, ring, ring.radius, ML_PROJECT_WORLD, ML_PROJECT_SCREEN);
  if (!edge || !Number.isFinite(edge.x)) return;
  const r = Math.max(6, Math.abs(edge.x - cx));
  const k = Math.max(6, Math.min(18, r * 0.28));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(-r, -r + k); ctx.lineTo(-r, -r); ctx.lineTo(-r + k, -r);
  ctx.moveTo(r - k, -r); ctx.lineTo(r, -r); ctx.lineTo(r, -r + k);
  ctx.moveTo(r, r - k); ctx.lineTo(r, r); ctx.lineTo(r - k, r);
  ctx.moveTo(-r + k, r); ctx.lineTo(-r, r); ctx.lineTo(-r, r - k);
  ctx.stroke();
  ctx.restore();
}

// The 60 ms linear transform tween .ml2-mark wears, so the glyph moves with its DOM label.
export function tweenedMarkPoint(mark, now, reduced) {
  if (reduced || !(mark.movedAt > 0)) return [mark.x, mark.y];
  const t = (now - mark.movedAt) / 60;
  if (!(t < 1) || !(t >= 0)) return [mark.x, mark.y];
  return [mark.fromX + (mark.x - mark.fromX) * t, mark.fromY + (mark.y - mark.fromY) * t];
}

/** Massline world marks (ghost, cut/snag glyphs, cloak and orbit ticks), from masslineHud.js lean records. */
export function drawMasslineMarks(ctx, layer, ml, project, now, camera) {
  if (!ml || !ml.active || typeof project !== 'function') return;
  const reduced = !!ml.reducedMotion;
  if (ml.ghost.show && ml.ghost.count >= 2) {
    ctx.save();
    ctx.strokeStyle = ml.ghost.hot ? 'rgba(255,217,140,0.85)' : 'rgba(140,190,235,0.5)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.setLineDash([3, 7]);
    strokeWorldPath(ctx, project, ml.ghost.points, ml.ghost.count);
    ctx.restore();
  }
  if (ml.threat.show) {
    // A bare hot X, 26 px, 3 px bars rotated 45deg, drop-shadow(0 0 6px currentColor).
    const [x, y] = tweenedMarkPoint(ml.threat, now, reduced);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ff8a5c';
    ctx.shadowColor = ml.threat.offscreen ? 'rgba(2,6,11,0.92)' : '#ff8a5c';
    ctx.shadowBlur = ml.threat.offscreen ? 7 : 6;
    ctx.fillRect(-1.5, -13, 3, 26);
    ctx.fillRect(-13, -1.5, 26, 3);
    ctx.restore();
  }
  if (ml.snag.show) {
    // A 22 px square, 2 px lamp border with a dashed right edge, box-shadow 0 0 8px currentColor.
    const [x, y] = tweenedMarkPoint(ml.snag, now, reduced);
    const lamp = layer.colors.lamp;
    ctx.save();
    ctx.translate(x - 11, y - 11);
    ctx.strokeStyle = lamp;
    ctx.lineWidth = 2;
    ctx.save();
    ctx.shadowColor = ml.snag.offscreen ? 'rgba(2,6,11,0.92)' : lamp;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(21, 1); ctx.lineTo(1, 1); ctx.lineTo(1, 21); ctx.lineTo(21, 21);
    ctx.stroke();
    ctx.restore();
    ctx.setLineDash([6, 4]); // Chrome draws a 2 px dashed border as ~6 px dashes
    ctx.beginPath(); ctx.moveTo(21, 0); ctx.lineTo(21, 22); ctx.stroke();
    ctx.restore();
  }
  if (ml.cloak.show) cornerTicks(ctx, project, camera, ml.cloak, layer.colors.bone62, 1.4, .62);
  if (ml.orbit.show) cornerTicks(ctx, project, camera, ml.orbit, 'rgba(140,190,235,0.52)', 1.2, 1);
}

export function paintFlightMarkers(layer, source = {}) {
  if (!layer) return false;
  const ctx = layer.begin();
  if (!ctx) return false;
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : 0;
  const reduced = !!source.reducedMotion;
  // Lean families keep their old stacking: floor-pad dots sat under the HUD (z0), the Massline
  // layer under the markers (z6), the threat halo over them (z13).
  if (source.floorPads) drawFloorPadDots(ctx, layer, source.floorPads);
  const project = source.projections?.active ? source.projections.project : source.worldToScreen;
  if (source.massline && project) drawMasslineMarks(ctx, layer, source.massline, project, now, source.camera);
  drawThreatRing(ctx, layer, source.threatRing, layer.width, layer.height);
  if (source.contactMarkRecs) {
    const recs = source.contactMarkRecs;
    const n = Math.min(recs.length, source.contactMarkCount | 0);
    for (let i = 0; i < n; i++) {
      const rec = recs[i];
      paintContactMark(ctx, layer, rec.x, rec.y, rec.relation, rec.shape, rec.variant);
    }
  }
  for (const rec of source.gravityMarkOverlays || []) drawGravityMark(ctx, layer, rec, now, reduced);
  for (const rec of source.momentumSinkOverlays || []) drawMomentumSink(ctx, layer, rec);
  for (let i = 0; i < source.sensePipCount; i++) {
    const pip = source.sensePips[i];
    drawTextPlate(ctx, layer, pip.text, pip.x, pip.y, pip.tint);
  }
  drawTargetBars(ctx, layer, source.targetBars);
  drawAimTag(ctx, layer, source.lineTargetTag, source.lineTargetText);
  drawLockDiamond(ctx, layer, source.lockDiamond, now, reduced);
  drawProTick(ctx, layer, source.proTick);
  drawLockRing(ctx, layer, source);
  if (source.threatHalo) drawThreatHaloRecords(ctx, layer, source.threatHalo, now, reduced);
  return true;
}

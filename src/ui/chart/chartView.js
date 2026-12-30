// Chart view — the terrain under one continuous zoom.
//
// One canvas painter over the chart world model: sector basins, lanes and
// faction fronts at the wide bands; rock-field density drawn as scattered
// rock shapes and hazard zones as lit boundaries at the mid band; individual
// rocks baked at the local band. Bands cross-fade in log-zoom
// (`bandWeightsForZoom`) so nothing pops when the camera crosses a threshold.
//
// Cost shape (the brief's structure): static terrain is baked ONCE per band
// per spatial tile into an offscreen canvas (cache keyed by band, tile and
// scale bucket; when the model's ground revision moves, a tile re-signs its
// own slice at its own pixels and is repainted only if that slice changed —
// moving traffic never touches the ground). Tiles are slippy-map style: their
// world size follows the camera's pixels-per-WU quantized to a power of two,
// so a frame always blits a few dozen tiles whatever the zoom — baking at a
// fixed world tile size would mint thousands of canvases at local zoom.
// A frame is then tile blits at the bands' weights plus live marks drawn
// fresh — traffic, wrecks, pickups, ticked rings and holder names — because
// those move or turn with the camera. Headless (no canvas factory) the same
// feature drawing runs un-baked at the live projection, which is what the
// node tests exercise.

import { ChartCamera } from './chartCamera.js';
import { collectChartMarks, chartLayerById } from './chartLayers.js';
import { MAP_SCREEN_AXIS } from '../chart/chartInput.js';
import { canvasFont } from '../canvasFonts.js';
import {
  CHART_STYLE, CLASS_RGB, dominionColours, drawTickedRings, hash01, rockOutline, rgbaStr,
} from './chartStyle.js';
import { clampNumber } from '../../core/math.js';

export const TILE_CANVAS_PX = 256;
const TILE_CACHE_MAX = 160;
const ROCKFIELD_SCATTER_MAX = 72;
// Composed ground cache: an oversized canvas anchored to a 64 px focus cell scrolls a few pixels
// between redraws, so unchanged ticks blit one image instead of walking every band's tiles.
const GROUND_CELL_PX = 64;
const GROUND_CACHE_PAD = GROUND_CELL_PX / 2 + 2;

const sstep = (a, b, x) => { const t = clampNumber((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Band weights at a legacy zoom scalar. The mid band fades in across
 * zoom 1.55→2.2 (it fully owns the view at chartLod's mid threshold, 2.2);
 * the local band fades in across 2.35→2.8 (fully local at chartLod's local
 * threshold, 2.8). Weights always sum to 1.
 */
export function bandWeightsForZoom(zoom) {
  const z = Number(zoom) || 1;
  const midIn = sstep(1.55, 2.2, z);
  const localIn = sstep(2.35, 2.8, z);
  return { system: 1 - midIn, mid: midIn * (1 - localIn), local: localIn };
}

/** Deterministic scatter of representative rocks inside a rock-field feature. */
export function scatterRockfieldPoints(field, max = ROCKFIELD_SCATTER_MAX) {
  const count = clampNumber(Math.round(Number(field && field.count) || 24), 1, max);
  const R = Math.max(0, Number(field && field.radius) || 0);
  const phase = hash01(field && field.id) * Math.PI * 2;
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const r = R * 0.9 * Math.sqrt((i + 0.5) / count);
    const a = i * 2.399963 + phase; // golden angle: even cover, no clumps, no RNG
    pts.push({
      x: field.x + Math.cos(a) * r,
      z: field.z + Math.sin(a) * r * 0.86,
      radiusWU: clampNumber(R * 0.035, 4, 60),
      seed: hash01(`${field.id}:${i}`),
    });
  }
  return pts;
}

/** The ground features one tile at `tileSize` draws: centre inside the tile, or within reach of its disc. */
function tileSlice(features, tx, tz, tileSize) {
  const minX = tx * tileSize; const maxX = minX + tileSize;
  const minZ = tz * tileSize; const maxZ = minZ + tileSize;
  return features.filter((f) => {
    const r = Math.min(Math.abs(Number(f.radius) || 0), 8192);
    return f.x >= minX - r && f.x <= maxX + r && f.z >= minZ - r && f.z <= maxZ + r;
  });
}

const idHashes = new Map();
function hashText(text) {
  const s = String(text == null ? '' : text);
  let h = idHashes.get(s);
  if (h !== undefined) return h;
  h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h >>>= 0;
  if (idHashes.size > 8192) idHashes.clear();
  idHashes.set(s, h);
  return h;
}
const mixHash = (h, v) => Math.imul((h ^ (v | 0)) >>> 0, 16777619) >>> 0;

/**
 * A tile's slice of the ground, signed at the tile's own pixels: identity, kind, holder, the
 * current-sector rim, count, and place and size to half a baked pixel. Equal signatures paint the
 * same tile, so a tile is rebaked only when one of these moved.
 */
function sliceSignature(slice, bakeScale) {
  const q = bakeScale * 2;
  let h = mixHash(2166136261, slice.length);
  for (const f of slice) {
    h = mixHash(h, hashText(f.id));
    h = mixHash(h, hashText(f.kind));
    h = mixHash(h, f.factionId ? hashText(f.factionId) : 0);
    h = mixHash(h, f.current ? 1 : 0);
    h = mixHash(h, Number(f.count) || 0);
    h = mixHash(h, Math.round((Number(f.x) || 0) * q));
    h = mixHash(h, Math.round((Number(f.z) || 0) * q));
    h = mixHash(h, Math.round((Number(f.radius) || 0) * q));
  }
  return h;
}

function defaultCreateCanvas() {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      return () => document.createElement('canvas');
    }
  } catch (_) { /* headless */ }
  return null;
}

export class ChartView {
  constructor(options = {}) {
    // Flight already paints the real rocks. The sector disc and representative
    // rock scatter belong to the atlas, where individual bodies are unresolved.
    this._flight = !!options.flight;
    this._createCanvas = options.createCanvas || defaultCreateCanvas();
    this._tiles = new Map(); // key -> {canvas, band, tx, tz}
    this._groundCache = null;
    this.bandRefreshes = 0;
    this.stats = { tilesDrawn: 0, tilesBaked: 0, liveMarks: 0, bands: {} };
  }

  /** Free every baked tile (chart hidden). */
  release() {
    this._tiles.clear();
    if (this._groundCache && this._groundCache.canvas) {
      try {
        this._groundCache.canvas.width = 0;
        this._groundCache.canvas.height = 0;
      } catch (_) { /* stub canvas */ }
    }
    this._groundCache = null;
  }

  get tileCount() { return this._tiles.size; }

  /**
   * Paint the terrain for one frame. `camera` is a ChartCamera (or any plain
   * {focusGlobal, spanWU} map-camera, adopted by cut). `viewport` is the
   * camera viewport {x,y,width,height} in CSS pixels (the chart screen's
   * clear-field-centred viewport). Returns draw stats.
   */
  draw(g, { model, camera, viewport, layers = {}, factionNameOf = null, selectedId = null, isSectorCharted = null, terrainKey = '', liveMarks = true, rangeRings = true, pixelRatio: pixelRatioOption = 0, state = null, holderLiftPx = 0, holderTopPx = 0 } = {}) {
    const stats = { tilesDrawn: 0, tilesBaked: 0, liveMarks: 0, bands: {} };
    this.stats = stats;
    // where this frame's holder names stand on screen: the chart's names seat around them
    this.holderNameRects = [];
    if (!g || !model || !camera || !viewport || !(viewport.width > 0) || !(viewport.height > 0)) return stats;

    const cam = camera instanceof ChartCamera ? camera : new ChartCamera().syncFrom(camera);
    const pxPerWU = cam.pixelsPerWU(viewport);
    if (!(pxPerWU > 0)) return stats;
    const weights = bandWeightsForZoom(cam.zoom);
    const factionOn = layers.faction !== false;

    // World bounds under the viewport corners (axis is flipped, so min/max both ways).
    const c1 = cam.screenToWorld({ x: viewport.x, y: viewport.y }, viewport);
    const c2 = cam.screenToWorld({ x: viewport.x + viewport.width, y: viewport.y + viewport.height }, viewport);
    const bounds = {
      minX: Math.min(c1.x, c2.x), maxX: Math.max(c1.x, c2.x),
      minZ: Math.min(c1.z, c2.z), maxZ: Math.max(c1.z, c2.z),
    };

    const sectorFeatures = model.staticFeaturesForBand('system');
    const sectorById = new Map();
    for (const f of sectorFeatures) if (f.kind === 'sector') sectorById.set(f.sectorId, f);

    const project = (wx, wz) => cam.worldToScreen({ x: wx, z: wz }, viewport);
    const layerKey = `${factionOn ? 'f' : 'nf'}:${terrainKey || ''}`;

    for (const band of ['system', 'mid', 'local']) {
      const weight = weights[band];
      if (weight > 0.02) stats.bands[band] = weight;
    }

    // Terrain bands are composed once per band / zoom / focus cell / ground revision into an
    // oversized cached canvas, then blitted at the exact sub-cell offset so scrolling stays
    // smooth. Live marks, names and rings are still painted fresh below.
    // Only the small flight scope requests composition. Keep the full-screen
    // chart on its tile cache, especially while zooming on high-DPI displays.
    const pixelRatio = Number(pixelRatioOption);
    const groundCache = this._createCanvas && !liveMarks && pixelRatio > 0
      ? this._groundCacheFor({ model, cam, pxPerWU, viewport, weights, factionOn, layerKey, sectorById, stats, isSectorCharted, pixelRatio })
      : null;
    if (groundCache) {
      const focus = cam.focusGlobal;
      const dx = MAP_SCREEN_AXIS * (groundCache.anchor.x - focus.x) * pxPerWU;
      const dy = MAP_SCREEN_AXIS * (groundCache.anchor.z - focus.z) * pxPerWU;
      const left = viewport.x - GROUND_CACHE_PAD + dx;
      const top = viewport.y - GROUND_CACHE_PAD + dy;
      const clip = typeof g.save === 'function' && typeof g.beginPath === 'function'
        && typeof g.rect === 'function' && typeof g.clip === 'function' && typeof g.restore === 'function';
      if (clip) {
        g.save();
        g.beginPath();
        g.rect(viewport.x, viewport.y, viewport.width, viewport.height);
        g.clip();
      }
      if (typeof g.drawImage === 'function') g.drawImage(groundCache.canvas, left, top, groundCache.cssW, groundCache.cssH);
      if (clip) g.restore();
      stats.tilesDrawn += groundCache.tilesDrawn;
    } else {
      this._drawBands(g, { model, camera: cam, viewport, weights, factionOn, layerKey, sectorById, stats, isSectorCharted });
    }

    // Live marks: only the local band carries moving things.
    if (liveMarks && weights.local > 0.02) {
      stats.liveMarks += this._drawLiveMarks(g, model, weights.local, project, viewport, selectedId, state, layers);
    }

    // Holder names over their basins, wide band only, behind the screen's tokens
    // (this view paints before them). Centroid of each holder's on-screen sectors.
    if (factionOn && weights.system > 0.03 && typeof factionNameOf === 'function') {
      stats.liveMarks += this._drawHolderNames(g, sectorFeatures, weights.system, project, bounds, viewport, factionNameOf, pxPerWU, isSectorCharted, holderLiftPx, holderTopPx);
    }

    // Ticked range rings about the focus: live, because they turn with zoom.
    const focusPx = project(cam.focusGlobal.x, cam.focusGlobal.z);
    if (rangeRings) drawTickedRings(g, {
      cx: focusPx.x, cy: focusPx.y, pxPerWU, spanWU: cam.spanWU,
      turn: cam.current.logSpan, alpha: 0.35 + 0.65 * weights.local,
    });

    return stats;
  }

  _groundCacheFor({ model, cam, pxPerWU, viewport, weights, factionOn, layerKey, sectorById, stats, isSectorCharted, pixelRatio }) {
    const focus = cam.focusGlobal;
    const cellWU = GROUND_CELL_PX / Math.max(pxPerWU, 1e-9);
    const cellX = Math.floor(focus.x / cellWU);
    const cellZ = Math.floor(focus.z / cellWU);
    const anchor = { x: (cellX + 0.5) * cellWU, z: (cellZ + 0.5) * cellWU };
    const key = [
      model.staticRevision || 0,
      layerKey,
      pxPerWU,
      weights.system, weights.mid, weights.local,
      viewport.width, viewport.height,
      pixelRatio,
      cellX, cellZ,
    ].join('|');
    let cache = this._groundCache;
    if (cache && cache.key === key && cache.model === model && cache.canvas && cache.ctx) return cache;

    let canvas = cache && cache.canvas ? cache.canvas : null;
    if (!canvas) {
      try { canvas = this._createCanvas(); } catch (_) { canvas = null; }
    }
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const cssW = viewport.width + GROUND_CACHE_PAD * 2;
    const cssH = viewport.height + GROUND_CACHE_PAD * 2;
    const pw = Math.max(1, Math.round(cssW * pixelRatio));
    const ph = Math.max(1, Math.round(cssH * pixelRatio));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const cg = canvas.getContext('2d');
    if (!cg) return null;
    if (typeof cg.setTransform === 'function') cg.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (typeof cg.clearRect === 'function') cg.clearRect(0, 0, cssW, cssH);

    const anchorCam = new ChartCamera({
      focusGlobal: anchor,
      spanWU: cam.spanWU,
      minSpanWU: cam.minSpanWU,
      maxSpanWU: cam.maxSpanWU,
      reducedMotion: true,
    });
    const cacheViewport = { x: GROUND_CACHE_PAD, y: GROUND_CACHE_PAD, width: viewport.width, height: viewport.height };
    const renderStats = { tilesDrawn: 0, tilesBaked: 0, liveMarks: 0, bands: {} };
    this._drawBands(cg, {
      model, camera: anchorCam, viewport: cacheViewport, weights, factionOn, layerKey, sectorById,
      stats: renderStats, isSectorCharted, overscan: GROUND_CACHE_PAD,
    });
    stats.tilesBaked += renderStats.tilesBaked;
    cache = {
      key, model, canvas, ctx: cg, anchor, cssW, cssH,
      tilesDrawn: renderStats.tilesDrawn,
    };
    this._groundCache = cache;
    return cache;
  }

  _drawBands(g, { model, camera, viewport, weights, factionOn, layerKey, sectorById, stats, isSectorCharted = null, overscan = 0 }) {
    const pxPerWU = camera.pixelsPerWU(viewport);
    if (!(pxPerWU > 0)) return false;
    const p1 = camera.screenToWorld({ x: viewport.x - overscan, y: viewport.y - overscan }, viewport);
    const p2 = camera.screenToWorld({ x: viewport.x + viewport.width + overscan, y: viewport.y + viewport.height + overscan }, viewport);
    const bounds = {
      minX: Math.min(p1.x, p2.x), maxX: Math.max(p1.x, p2.x),
      minZ: Math.min(p1.z, p2.z), maxZ: Math.max(p1.z, p2.z),
    };
    const project = (wx, wz) => camera.worldToScreen({ x: wx, z: wz }, viewport);
    this.bandRefreshes += 1;
    for (const band of ['system', 'mid', 'local']) {
      const weight = weights[band];
      if (!(weight > 0.02)) continue;
      stats.bands[band] = weight;
      const baked = this._drawBandBaked(g, {
        band, weight, model, bounds, project, pxPerWU, factionOn, layerKey, sectorById, stats, isSectorCharted,
      });
      if (!baked) {
        // No canvas factory (headless): draw the band's static features live.
        const features = model.staticFeaturesForBand(band);
        this._drawStaticFeatures(g, features, band, project, pxPerWU, { factionOn, sectorById, alpha: weight, isSectorCharted });
        stats.tilesDrawn += 1;
      }
    }
    return true;
  }

  _drawBandBaked(g, { band, weight, model, bounds, project, pxPerWU, factionOn, layerKey, sectorById, stats, isSectorCharted = null }) {
    if (!this._createCanvas) return false;
    const scaleExp = Math.round(Math.log2(Math.max(pxPerWU, 1e-9)));
    const bakeScale = Math.pow(2, scaleExp); // px per WU inside the tile canvas
    const tileSize = TILE_CANVAS_PX / bakeScale; // world units per tile edge at this scale
    const tx0 = Math.floor(bounds.minX / tileSize);
    const tx1 = Math.floor(bounds.maxX / tileSize);
    const tz0 = Math.floor(bounds.minZ / tileSize);
    const tz1 = Math.floor(bounds.maxZ / tileSize);
    // Ground only: the moving marks never reach a baked tile, so traffic never stales one.
    const revision = model.staticRevision || 0;
    let groundFeatures = null;
    let sectorsSignature = 0;

    g.save();
    g.globalAlpha = Math.min(1, weight);
    for (let tz = tz0; tz <= tz1; tz += 1) {
      for (let tx = tx0; tx <= tx1; tx += 1) {
        const key = `${band}:s${scaleExp}:${tx},${tz}:${layerKey}`;
        let tile = this._tiles.get(key);
        // A tile baked at an older ground revision is re-read, not thrown away: its slice of the
        // ground is signed at the tile's own pixels, and it is repainted (into the same canvas)
        // only when something it draws moved by half a tile pixel or more. A rock drifting a few
        // units under a wide view, or a change elsewhere in the sector, leaves it as it is.
        if (!tile || tile.revision !== revision) {
          if (!groundFeatures) {
            groundFeatures = model.staticFeaturesForBand(band);
            // A lane is painted in both holders' colours from the sector table, so every tile's
            // signature carries the sectors' holders and rims too.
            sectorsSignature = sliceSignature([...sectorById.values()], 1);
          }
          const slice = tileSlice(groundFeatures, tx, tz, tileSize);
          const signature = mixHash(sliceSignature(slice, bakeScale), sectorsSignature);
          if (!tile || tile.signature !== signature) {
            tile = this._bakeTile({ band, tx, tz, tileSize, bakeScale, features: slice, factionOn, sectorById, key, isSectorCharted, reuse: tile });
            if (!tile) { g.restore(); return false; }
            tile.signature = signature;
            stats.tilesBaked += 1;
          }
          tile.revision = revision;
        }
        const centreW = { x: (tx + 0.5) * tileSize, z: (tz + 0.5) * tileSize };
        const sc = project(centreW.x, centreW.z);
        const size = tileSize * pxPerWU;
        if (typeof g.drawImage === 'function') {
          g.drawImage(tile.canvas, sc.x - size / 2, sc.y - size / 2, size, size);
          stats.tilesDrawn += 1;
        }
      }
    }
    g.restore();
    return true;
  }

  _bakeTile({ band, tx, tz, tileSize, bakeScale, features, factionOn, sectorById, key, isSectorCharted = null, reuse = null }) {
    // A stale tile repaints into its own canvas (a size write clears it and resets its state).
    let canvas = reuse ? reuse.canvas : null;
    if (!canvas) {
      try { canvas = this._createCanvas(); } catch (_) { return null; }
    }
    if (!canvas) return null;
    canvas.width = TILE_CANVAS_PX;
    canvas.height = TILE_CANVAS_PX;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;

    const centreX = (tx + 0.5) * tileSize;
    const centreZ = (tz + 0.5) * tileSize;
    const project = (wx, wz) => ({
      x: TILE_CANVAS_PX / 2 + MAP_SCREEN_AXIS * (wx - centreX) * bakeScale,
      y: TILE_CANVAS_PX / 2 + MAP_SCREEN_AXIS * (wz - centreZ) * bakeScale,
    });

    // Machined dark plate with a quiet grid, one plate per tile.
    ctx.save();
    ctx.fillStyle = rgbaStr(CHART_STYLE.plate, this._flight ? .12 : CHART_STYLE.plateAlpha);
    ctx.fillRect(0, 0, TILE_CANVAS_PX, TILE_CANVAS_PX);
    ctx.strokeStyle = rgbaStr(CHART_STYLE.plateLine, 0.055);
    ctx.lineWidth = 1;
    ctx.beginPath();
    const cells = 8;
    for (let i = 1; i < cells; i += 1) {
      const p = (TILE_CANVAS_PX / cells) * i;
      ctx.moveTo(p, 0); ctx.lineTo(p, TILE_CANVAS_PX);
      ctx.moveTo(0, p); ctx.lineTo(TILE_CANVAS_PX, p);
    }
    ctx.stroke();
    ctx.restore();

    this._drawStaticFeatures(ctx, features, band, project, bakeScale, { factionOn, sectorById, isSectorCharted });

    // Cache with a hard cap: oldest tiles go first (Map insertion order).
    if (reuse) this._tiles.delete(key);
    this._tiles.set(key, { canvas, band, tx, tz, revision: -1, signature: NaN });
    while (this._tiles.size > TILE_CACHE_MAX) {
      const oldest = this._tiles.keys().next().value;
      if (oldest === key) break;
      this._tiles.delete(oldest);
    }
    return this._tiles.get(key);
  }

  _drawStaticFeatures(g, features, band, project, scale, { factionOn, sectorById, alpha = 1, isSectorCharted = null } = {}) {
    if (!g || typeof g.beginPath !== 'function') return;
    g.save();
    if (alpha < 1) g.globalAlpha = Math.max(0, Math.min(1, alpha));
    const byKind = (kind) => features.filter((f) => f.kind === kind);
    // Fog: an uncharted sector gets a ghost basin only — no lit rim, lane,
    // front, station mark or holder name (the token layer stubs its lanes
    // the same way). No callback (tests, headless) means everything charted.
    const charted = (f) => !isSectorCharted || !f || !f.sectorId || !!isSectorCharted(f.sectorId);
    const bothCharted = (a, b) => charted(a) && charted(b);

    // Sector basins: the holder's hue pools behind its disc, rim lit.
    if (!this._flight) for (const f of byKind('sector')) {
      const p = project(f.x, f.z);
      const r = Math.max(0, (Number(f.radius) || 0) * scale);
      if (!(r > 1)) continue;
      const known = charted(f);
      const dim = known ? 1 : 0.3; // uncharted: a ghost disc, no lit rim
      const tint = factionOn && known ? dominionColours(f.factionId).tint : [154, 168, 188];
      g.save();
      const grad = typeof g.createRadialGradient === 'function'
        ? g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r) : null;
      if (grad && typeof grad.addColorStop === 'function') {
        grad.addColorStop(0, rgbaStr(tint, (f.current ? 0.32 : 0.26) * dim));
        grad.addColorStop(0.62, rgbaStr(tint, 0.14 * dim));
        grad.addColorStop(1, rgbaStr(tint, 0.06 * dim));
        g.fillStyle = grad;
      } else {
        g.fillStyle = rgbaStr(tint, 0.16 * dim);
      }
      g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
      if (known) {
        g.strokeStyle = rgbaStr(tint, f.current ? 0.62 : 0.5);
        g.lineWidth = f.current ? 1.4 : 1.1;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }

    // Rock fields as scattered rock shapes (mid band upward).
    if (band !== 'system') {
      if (!this._flight) for (const f of byKind('rockfield')) {
        if (!charted(f)) continue;
        for (const rock of scatterRockfieldPoints(f)) {
          const p = project(rock.x, rock.z);
          const rr = Math.max(1.2, rock.radiusWU * scale);
          if (rr < 1) continue;
          const outline = rockOutline(rock.seed);
          g.save();
          g.fillStyle = rgbaStr(CHART_STYLE.ore, 0.34);
          g.strokeStyle = rgbaStr(CHART_STYLE.ore, 0.72);
          g.lineWidth = 1;
          g.beginPath();
          outline.forEach((pt, i) => {
            const x = p.x + pt.x * rr;
            const y = p.y + pt.y * rr;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          });
          g.closePath();
          g.fill();
          g.stroke();
          g.restore();
        }
      }
      // Hazard zones: a lit boundary, danger ink only on the rim.
      for (const f of byKind('hazard')) {
        if (!charted(f)) continue;
        const p = project(f.x, f.z);
        const r = Math.max(0, (Number(f.radius) || 0) * scale);
        if (!(r > 2)) continue;
        g.save();
        g.fillStyle = rgbaStr(CHART_STYLE.danger, 0.05);
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
        if (typeof g.setLineDash === 'function') g.setLineDash([5, 4]);
        g.strokeStyle = rgbaStr(CHART_STYLE.danger, 0.7);
        g.lineWidth = 1.3;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke();
        if (typeof g.setLineDash === 'function') g.setLineDash([]);
        g.strokeStyle = rgbaStr(CHART_STYLE.danger, 0.28);
        g.beginPath(); g.arc(p.x, p.y, r * 0.72, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
    }

    // Lanes between sector seats (wide bands; at local zoom they are far off-frame).
    if (band !== 'local') {
      for (const f of byKind('lane')) {
        const a = sectorById && sectorById.get(f.fromSectorId);
        const b = sectorById && sectorById.get(f.toSectorId);
        if (!a || !b || !bothCharted(a, b)) continue;
        const pa = project(a.x, a.z);
        const pb = project(b.x, b.z);
        const ca = factionOn ? dominionColours(f.factionId).lane : [154, 168, 188];
        const cbF = factionOn ? dominionColours(b.factionId).lane : [154, 168, 188];
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(8,12,16,.7)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
        const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
        g.strokeStyle = rgbaStr(ca, 0.55); g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(mid.x, mid.y); g.stroke();
        g.strokeStyle = rgbaStr(cbF, 0.55);
        g.beginPath(); g.moveTo(mid.x, mid.y); g.lineTo(pb.x, pb.y); g.stroke();
        g.restore();
      }
      // Fronts: the border post where a lane crosses between holders.
      for (const f of byKind('front')) {
        const fa = sectorById && sectorById.get(f.fromSectorId);
        const fb = sectorById && sectorById.get(f.toSectorId);
        if (fa && fb && !bothCharted(fa, fb)) continue;
        const p = project(f.x, f.z);
        g.save();
        g.fillStyle = rgbaStr(CHART_STYLE.danger, 0.85);
        g.beginPath(); g.arc(p.x, p.y, 2.6, 0, Math.PI * 2); g.fill();
        g.strokeStyle = rgbaStr(CHART_STYLE.danger, 0.5);
        g.lineWidth = 1.2;
        g.beginPath(); g.arc(p.x, p.y, 7, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
    }

    // Stations and gates as small baked marks under the screen's token art,
    // sourced from the stations layer (chartLayers.js) over this tile's slice.
    const stationLayer = chartLayerById('stations');
    const stationMarks = !this._flight && stationLayer ? stationLayer.marksFor(null, band, null, { features }) : [];
    for (const f of stationMarks) {
      if (!charted(f)) continue;
      const p = project(f.x, f.z);
      const isGate = f.kind === 'gate';
      const rgb = isGate ? CLASS_RGB.gate.split(',').map(Number) : CLASS_RGB.station.split(',').map(Number);
      const r = clampNumber(Math.max(2.5, (Number(f.radius) || 0) * scale * 0.4), 2.5, 9);
      g.save();
      g.strokeStyle = rgbaStr(rgb, 0.75);
      g.fillStyle = rgbaStr(rgb, 0.18);
      g.lineWidth = 1.2;
      g.beginPath();
      if (isGate) {
        g.arc(p.x, p.y, r, 0, Math.PI * 2);
      } else {
        g.moveTo(p.x, p.y - r); g.lineTo(p.x + r, p.y); g.lineTo(p.x, p.y + r); g.lineTo(p.x - r, p.y);
        g.closePath();
      }
      g.fill();
      g.stroke();
      g.restore();
    }

    // Individual rocks, baked at the local band (they are the local terrain).
    if (!this._flight && band === 'local') {
      for (const f of byKind('rock')) {
        const p = project(f.x, f.z);
        const rr = clampNumber(Math.max(1.4, (Number(f.radius) || 0) * scale), 1.4, 90);
        const outline = rockOutline(hash01(f.id));
        g.save();
        g.fillStyle = rgbaStr(CHART_STYLE.ore, 0.3);
        g.strokeStyle = rgbaStr(CHART_STYLE.ore, 0.7);
        g.lineWidth = 1;
        g.beginPath();
        outline.forEach((pt, i) => {
          const x = p.x + pt.x * rr;
          const y = p.y + pt.y * rr;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }
    }

    g.restore();
  }

  _drawLiveMarks(g, model, weight, project, viewport, selectedId, state = null, layers = {}) {
    let drawn = 0;
    // Live marks come from the layer table (chartLayers.js): traffic,
    // wrecks-and-pickups and sector-clock world events at the local band,
    // stance included. Remembered contacts stay the screen's local draw
    // (it owns their fading memory marks). World events read the caller's
    // state clock; without one they stay off, every other layer unchanged.
    // The screen's Events switch keys the world-events layer (chartLegend's
    // toggle map), so the live paint answers to the same switch.
    const layerIds = ['traffic', 'wrecks-pickups'];
    if (!layers || layers.events !== false) layerIds.push('world-events');
    const marks = collectChartMarks(model, 'local', null, {
      layerIds,
      state,
      sectorId: model && model.sectorId,
    });
    const x0 = viewport.x - 48; const x1 = viewport.x + viewport.width + 48;
    const y0 = viewport.y - 48; const y1 = viewport.y + viewport.height + 48;
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, weight));
    for (const f of marks) {
      const p = project(f.x, f.z);
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      const selected = selectedId != null && String(f.focusId) === String(selectedId);
      g.save();
      if (f.kind === 'traffic') {
        const speed = Math.hypot(Number(f.vx) || 0, Number(f.vz) || 0);
        const ang = speed > 1
          ? Math.atan2(MAP_SCREEN_AXIS * (Number(f.vz) || 0), MAP_SCREEN_AXIS * (Number(f.vx) || 0))
          : -Number(f.rot || 0);
        const rgb = f.stance === 'hostile' ? CLASS_RGB.hostile
          : f.stance === 'friendly' ? CLASS_RGB.friendly : CLASS_RGB.neutral;
        g.translate(p.x, p.y);
        g.rotate(ang);
        g.fillStyle = `rgba(${rgb},0.9)`;
        g.beginPath();
        g.moveTo(6, 0); g.lineTo(-4, -3.4); g.lineTo(-4, 3.4);
        g.closePath();
        g.fill();
        if (selected) {
          g.strokeStyle = rgbaStr(CHART_STYLE.ink, 0.9);
          g.lineWidth = 1.2;
          g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.stroke();
        }
      } else if (f.kind === 'wreck') {
        g.translate(p.x, p.y);
        g.rotate(hash01(f.focusId) * Math.PI);
        g.fillStyle = `rgba(${CLASS_RGB.wreck},0.85)`;
        g.fillRect(-4, -4, 8, 8);
        if (selected) {
          g.strokeStyle = rgbaStr(CHART_STYLE.ink, 0.9);
          g.lineWidth = 1.2;
          g.strokeRect(-8, -8, 16, 16);
        }
      } else {
        g.strokeStyle = `rgba(${CLASS_RGB.objective},0.9)`;
        g.fillStyle = `rgba(${CLASS_RGB.objective},0.35)`;
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(p.x, p.y, selected ? 8 : 5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      g.restore();
      drawn += 1;
    }
    g.restore();
    return drawn;
  }

  _drawHolderNames(g, sectorFeatures, weight, project, bounds, viewport, factionNameOf, pxPerWU = 0, isSectorCharted = null, minLiftPx = 0, topPx = 0) {
    const groups = new Map();
    for (const f of sectorFeatures) {
      if (f.kind !== 'sector' || !f.factionId) continue;
      if (isSectorCharted && f.sectorId && !isSectorCharted(f.sectorId)) continue;
      if (f.x < bounds.minX || f.x > bounds.maxX || f.z < bounds.minZ || f.z > bounds.maxZ) continue;
      const list = groups.get(f.factionId) || [];
      list.push(f);
      groups.set(f.factionId, list);
    }
    let drawn = 0;
    g.save();
    if (typeof g.font === 'string' || 'font' in g) {
      try { g.font = canvasFont(600, 15, 'etch'); } catch (_) { /* stub ctx */ }
    }
    try { g.textAlign = 'center'; g.textBaseline = 'middle'; } catch (_) { /* stub ctx */ }
    try { if ('letterSpacing' in g) g.letterSpacing = '4px'; } catch (_) { /* stub ctx */ }
    for (const [factionId, list] of groups) {
      const label = String(factionNameOf(factionId) || '').toUpperCase();
      if (!label) continue;
      // Seat the name inside the holder's largest basin, above its token —
      // at the centroid it would sit under the token art and never be read.
      let seat = list[0];
      for (const f of list) if ((Number(f.radius) || 0) > (Number(seat.radius) || 0)) seat = f;
      const p = project(seat.x, seat.z);
      // at least clear of the holder's own token and its band ring (the screen passes that reach; the
      // galaxy graph's tokens grow with the window)
      const liftPx = Math.min(150, Math.max(40, Number(minLiftPx) || 0, (Number(seat.radius) || 0) * (pxPerWU || 0) * 0.75));
      // a token near the top of the field takes its holder's name under it rather than lose it under the chrome
      const y = p.y - liftPx >= Math.max(viewport.y, Number(topPx) || 0) + 14 ? p.y - liftPx : p.y + liftPx;
      if (p.x < viewport.x || p.x > viewport.x + viewport.width || y < viewport.y || y > viewport.y + viewport.height) continue;
      const tint = dominionColours(factionId).ink;
      g.fillStyle = rgbaStr(tint, 0.55 * Math.min(1, weight));
      if (typeof g.fillText === 'function') g.fillText(label, p.x, y);
      const tw = typeof g.measureText === 'function' ? (Number(g.measureText(label).width) || 0) : label.length * 13;
      this.holderNameRects.push({ x: p.x - tw / 2 - 4, y: y - 10, width: tw + 8, height: 20 });
      drawn += 1;
    }
    try { if ('letterSpacing' in g) g.letterSpacing = '0px'; } catch (_) { /* stub ctx */ }
    g.restore();
    return drawn;
  }
}


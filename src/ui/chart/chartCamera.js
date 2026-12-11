// Chart camera — one eased, log-scale camera for the zoomable chart.
//
// The span/focus arithmetic itself stays in src/ui/map/mapCamera.js (the pure
// module the chart screen's input already drives: cursor-anchored zoom,
// span limits, presets). This module owns what that one deliberately does
// not: ANIMATION. It holds a current and a target framing, eases between
// them in log-span (so zoom speed is constant in octaves, never in WU), and
// cuts instantly under reduced motion. One clock: `tick(dtS)` takes the
// delta the caller measured — no wall time, no Math.random, no DOM.
//
// The chart screen adopts its live map-camera into this one each frame
// (`syncFrom`) so the terrain the view paints and the marks the screen draws
// share one projection; fit/zoom/pan calls made on a ChartCamera ease the
// current framing toward the target until `tick` settles them.

import {
  createMapCamera,
  globalToScreen,
  screenToGlobal,
  pixelsPerWU,
  zoomForSpan,
  spanForZoom,
  zoomAt as mapZoomAt,
  panBy as mapPanBy,
  setFocus as mapSetFocus,
  setSpan as mapSetSpan,
  MAP_SPAN_MIN_WU,
  MAP_SPAN_MAX_WU,
  MAP_SPAN_REFERENCE_WU,
} from '../chart/chartInput.js';
import { bandForZoom } from './chartLod.js';

export { MAP_SPAN_MIN_WU, MAP_SPAN_MAX_WU, MAP_SPAN_REFERENCE_WU };

const DEFAULT_EASE_RATE = 7; // 1/s in log space: ~most of the move in 300 ms, settled by ~600 ms

function finite(v, fallback = 0) {
  return Number.isFinite(Number(v)) ? Number(v) : fallback;
}
function readXZ(p, fallbackX = 0, fallbackZ = 0) {
  return { x: finite(p && p.x, fallbackX), z: finite(p && (p.z ?? p.y), fallbackZ) };
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

export class ChartCamera {
  constructor(init = {}) {
    this.minSpanWU = Math.max(1, finite(init.minSpanWU, MAP_SPAN_MIN_WU) || MAP_SPAN_MIN_WU);
    this.maxSpanWU = Math.max(this.minSpanWU, finite(init.maxSpanWU, MAP_SPAN_MAX_WU) || MAP_SPAN_MAX_WU);
    this.reducedMotion = !!init.reducedMotion;
    this.easeRate = Math.max(0.1, finite(init.easeRate, DEFAULT_EASE_RATE) || DEFAULT_EASE_RATE);
    const focus = readXZ(init.focusGlobal);
    const span = clamp(finite(init.spanWU, MAP_SPAN_REFERENCE_WU) || MAP_SPAN_REFERENCE_WU, this.minSpanWU, this.maxSpanWU);
    this.current = { focus, logSpan: Math.log(span) };
    this.target = { focus: { ...focus }, logSpan: Math.log(span) };
  }

  /** Adopt a plain map-camera ({focusGlobal, spanWU}) as the framing at once — the live-route sync. */
  syncFrom(cameraLike) {
    if (!cameraLike) return this;
    const focus = readXZ(cameraLike.focusGlobal || cameraLike.focus);
    const span = clamp(finite(cameraLike.spanWU, Math.exp(this.current.logSpan)) || MAP_SPAN_REFERENCE_WU, this.minSpanWU, this.maxSpanWU);
    this.current = { focus, logSpan: Math.log(span) };
    this.target = { focus: { ...focus }, logSpan: Math.log(span) };
    return this;
  }

  /** Aim at a framing; eases unless reduced motion (then it is a cut). */
  aimAt(framing = {}) {
    const focus = readXZ(framing.focusGlobal || framing.focus, this.target.focus.x, this.target.focus.z);
    const span = clamp(finite(framing.spanWU, Math.exp(this.target.logSpan)) || MAP_SPAN_REFERENCE_WU, this.minSpanWU, this.maxSpanWU);
    this.target = { focus, logSpan: Math.log(span) };
    if (this.reducedMotion) this.cutToTarget();
    return this;
  }

  /** Jump to a framing with no easing (also what reduced motion does on every move). */
  cutTo(framing = {}) {
    this.aimAt(framing);
    this.cutToTarget();
    return this;
  }

  cutToTarget() {
    this.current = { focus: { ...this.target.focus }, logSpan: this.target.logSpan };
    return this;
  }

  setReducedMotion(reduced) {
    this.reducedMotion = !!reduced;
    if (this.reducedMotion) this.cutToTarget();
    return this;
  }

  /** Pan the target by a world delta (GLOBAL frame). */
  panBy(deltaGlobal) {
    const d = readXZ(deltaGlobal);
    const cam = mapPanBy(this.targetCamera(), d);
    return this.aimAt({ focusGlobal: cam.focusGlobal, spanWU: cam.spanWU });
  }

  /** Pan so the world follows the pointer: dragging right moves the view right. */
  panByScreen(dxPx, dyPx, viewport) {
    const cam = this.targetCamera();
    const px = pixelsPerWU(cam, viewport);
    if (!(px > 0)) return this;
    // Screen axes are flipped against world axes (MAP_SCREEN_AXIS in mapCamera):
    // a screen delta of +dx must move the focus by -dx/px in world x (and z),
    // which is exactly mapPanBy with the negated screen delta over pxPerWU when
    // the axis is -1. screenToGlobal gives the invariant form, used here.
    const a = screenToGlobal(cam, { x: 0, y: 0 }, viewport);
    const b = screenToGlobal(cam, { x: Number(dxPx) || 0, y: Number(dyPx) || 0 }, viewport);
    // Dragging content right by dx means the focus moves opposite on screen:
    // focus' = focus + (a - b) in world terms.
    return this.panBy({ x: a.x - b.x, z: a.z - b.z });
  }

  panTo(focusGlobal) {
    return this.aimAt({ focusGlobal, spanWU: Math.exp(this.target.logSpan) });
  }

  /** Log zoom about a fixed world point (the point under the cursor stays put in the target). */
  zoomAtWorld(cursorGlobal, factor) {
    const f = finite(factor, 1);
    if (!(f > 0)) return this;
    const cam = mapZoomAt(this.targetCamera(), readXZ(cursorGlobal, this.target.focus.x, this.target.focus.z), f);
    return this.aimAt({ focusGlobal: cam.focusGlobal, spanWU: cam.spanWU });
  }

  /** Log zoom about a screen point (wheel/pinch semantics). */
  zoomAtScreen(screenPt, factor, viewport) {
    const cursor = screenToGlobal(this.targetCamera(), screenPt, viewport);
    return this.zoomAtWorld(cursor, factor);
  }

  zoomBy(factor) {
    const cam = mapSetSpan(this.targetCamera(), clamp(Math.exp(this.target.logSpan) / (finite(factor, 1) || 1), this.minSpanWU, this.maxSpanWU));
    return this.aimAt({ focusGlobal: cam.focusGlobal, spanWU: cam.spanWU });
  }

  /**
   * Fit one feature ({x, z, radius}) in the viewport: the span covers the
   * feature's disc times `pad` (default 2.4x its diameter), clamped to the
   * camera's span limits. Eased like every other move.
   */
  fitToFeature(feature, viewport, { pad = 2.4 } = {}) {
    if (!feature) return this;
    const centre = readXZ(feature, this.target.focus.x, this.target.focus.z);
    const radius = Math.max(1, finite(feature.radius, 0));
    const minorPx = Math.min(finite(viewport && viewport.width, 0), finite(viewport && viewport.height, 0));
    // Span is in WU across the minor axis; a feature must fit the minor axis,
    // with pad headroom on both sides.
    const span = clamp(radius * 2 * Math.max(1, finite(pad, 2.4)), this.minSpanWU, this.maxSpanWU);
    void minorPx;
    return this.aimAt({ focusGlobal: centre, spanWU: span });
  }

  /** Fit world bounds ({minX,maxX,minZ,maxZ}) with `pad` headroom. */
  fitToBounds(bounds, viewport, { pad = 1.3 } = {}) {
    if (!bounds) return this;
    const w = Math.abs(finite(bounds.maxX) - finite(bounds.minX));
    const h = Math.abs(finite(bounds.maxZ) - finite(bounds.minZ));
    const span = clamp(Math.max(w, h) * Math.max(1, finite(pad, 1.3)), this.minSpanWU, this.maxSpanWU);
    return this.aimAt({
      focusGlobal: { x: (finite(bounds.minX) + finite(bounds.maxX)) / 2, z: (finite(bounds.minZ) + finite(bounds.maxZ)) / 2 },
      spanWU: span,
    });
  }

  /**
   * Ease the current framing toward the target by dt seconds (one clock,
   * caller-measured). Log-span interpolates geometrically. Returns true
   * while still moving. Reduced motion always cuts and reports settled.
   */
  tick(dtS) {
    if (this.reducedMotion) { this.cutToTarget(); return false; }
    const dt = Math.max(0, finite(dtS, 0));
    if (!(dt > 0) || this.isSettled) return this.isSettled;
    const alpha = Math.min(1, 1 - Math.exp(-dt * this.easeRate));
    const dLog = this.target.logSpan - this.current.logSpan;
    const dx = this.target.focus.x - this.current.focus.x;
    const dz = this.target.focus.z - this.current.focus.z;
    if (Math.abs(dLog) < 1e-5 && Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) {
      this.cutToTarget();
      return false;
    }
    this.current = {
      focus: {
        x: this.current.focus.x + dx * alpha,
        z: this.current.focus.z + dz * alpha,
      },
      logSpan: this.current.logSpan + dLog * alpha,
    };
    return !this.isSettled;
  }

  get isSettled() {
    return Math.abs(this.target.logSpan - this.current.logSpan) < 1e-9
      && this.target.focus.x === this.current.focus.x
      && this.target.focus.z === this.current.focus.z;
  }

  get focusGlobal() { return { ...this.current.focus }; }
  get spanWU() { return Math.exp(this.current.logSpan); }
  get targetSpanWU() { return Math.exp(this.target.logSpan); }
  /** The legacy zoom scalar of the current framing (20480 / span). */
  get zoom() { return zoomForSpan(this.spanWU); }
  get band() { return bandForZoom(this.zoom); }

  currentCamera() {
    return createMapCamera({ focusGlobal: this.current.focus, spanWU: this.spanWU, minSpanWU: this.minSpanWU, maxSpanWU: this.maxSpanWU });
  }

  targetCamera() {
    return createMapCamera({ focusGlobal: this.target.focus, spanWU: Math.exp(this.target.logSpan), minSpanWU: this.minSpanWU, maxSpanWU: this.maxSpanWU });
  }

  pixelsPerWU(viewport) { return pixelsPerWU(this.currentCamera(), viewport); }

  worldToScreen(worldPt, viewport) {
    return globalToScreen(this.currentCamera(), readXZ(worldPt), viewport);
  }

  screenToWorld(screenPt, viewport) {
    return screenToGlobal(this.currentCamera(), screenPt, viewport);
  }
}

export function createChartCamera(init = {}) {
  return new ChartCamera(init);
}

/** Zoom scalar <-> span helpers re-exported for the view (one conversion, mapCamera's). */
export { zoomForSpan, spanForZoom };

// The kit's canvas backing policy. A 2D canvas draws in backing-store pixels: sized to its CSS
// size it is soft on any display above 1x (a 150% laptop, a retina panel, browser zoom) while the
// DOM text beside it stays crisp. fitCanvas gives a canvas CSS size × the display's pixel ratio
// (capped at BACKING_RATIO_MAX) and scales the context so its caller keeps drawing in CSS pixels.
// Tests: test/kit-canvas.test.mjs.

/** Past 2x the extra pixels stop reading and the fill cost keeps climbing. */
export const BACKING_RATIO_MAX = 2;

/** The pixel ratio a canvas is backed at on this display; 1 where the host reports none. */
export function backingRatio() {
  const dpr = Number(globalThis.devicePixelRatio);
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(BACKING_RATIO_MAX, dpr) : 1;
}

// Thin instrument marks benefit from 2× sampling even on a 1× screen. Limit
// the extra fill to one 2560 × 1600 surface. Never lower native detail on a
// high-DPI panel. Flight overlays continue to use backingRatio independently.
export function menuBackingRatio(width, height) {
  const area = Math.max(1, width * height);
  return Math.min(BACKING_RATIO_MAX, Math.max(1, backingRatio(), Math.sqrt(4096000 / area)));
}

/**
 * Back `canvas` for a CSS box of `cssWidth` × `cssHeight` and scale `ctx` to CSS pixels.
 * The backing store is rewritten only when its size would change (assigning canvas.width clears
 * it), so it is safe to call every frame. Returns the CSS-pixel box the caller draws in.
 */
export function fitCanvas(canvas, cssWidth, cssHeight, ctx = null, ratioForBox = backingRatio) {
  const width = Math.max(1, Math.round(cssWidth));
  const height = Math.max(1, Math.round(cssHeight));
  const ratio = ratioForBox(width, height);
  const pxWidth = Math.max(1, Math.round(width * ratio));
  const pxHeight = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== pxWidth) canvas.width = pxWidth;
  if (canvas.height !== pxHeight) canvas.height = pxHeight;
  if (ctx && typeof ctx.setTransform === 'function') ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height, ratio };
}

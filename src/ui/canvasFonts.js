// Canvas 2D cannot read design tokens. This resolves them once so canvas text can.
//
// THE BUG THIS EXISTS TO KILL. Canvas 2D parses `ctx.font` with the CSS font shorthand parser, and
// that parser does NOT resolve custom properties. `ctx.font = '600 11px var(--mono,monospace)'` is
// invalid, so the assignment is silently discarded and the context keeps whatever it had — initially
// `10px sans-serif`. Verified directly in the browser rather than taken on trust:
//
//     ctx.font = '10px sans-serif';
//     ctx.font = '600 11px var(--mono,monospace)';
//     ctx.font  // -> "10px sans-serif"   (the assignment did nothing)
//
// So every such call site rendered in browser-default sans at browser-default size: the wrong
// typeface, which destroys the tabular alignment mono was chosen for, AND a size below the 12px
// floor that no stylesheet check could ever see. `techTree.js` found and fixed this for itself; the
// same defect was then sitting unnoticed in the star chart, the range, and the danger gradient.
//
// Tokens are read from the document element, so a theme scope that remaps a face is picked up on the
// next invalidation. Web fonts land after first paint, so the cache drops on `loadingdone` and the
// next redraw picks up the real face. An accessibility setting is a class on the root (the Readable
// font, high contrast), so a change to the root's class drops the cache too: turning Readable off
// loads no font, and canvas text kept the legible face.
//
// The roles are the grammar's and the Deckplate's (src/ui/deckplate/tokens.js): the face a canvas
// label wears is the same token the DOM text beside it reads, so a setting that remaps the tokens
// reaches canvas text as well. Nothing here names a face outright except in the no-document
// fallbacks, which never reach a player.

const FALLBACK = Object.freeze({
  mono: '"Instrument Sans", "SpaceFace Symbols", "Segoe UI", system-ui, -apple-system, sans-serif',
  sans: '"Instrument Sans", "SpaceFace Symbols", "Segoe UI", system-ui, -apple-system, sans-serif',
  data: '"Instrument Sans", "SpaceFace Symbols", "Segoe UI", sans-serif',
  display: '"Bricolage Grotesque", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif',
  subhead: '"Instrument Sans", "SpaceFace Symbols", "Segoe UI", sans-serif',
  body: '"Instrument Sans", "SpaceFace Symbols", "Segoe UI", sans-serif',
  read: '"Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif',
  label: '"Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif',
  numeral: '"Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif',
  etch: '"Archivo", "Bricolage Grotesque", "SpaceFace Symbols", system-ui, sans-serif',
  code: '"Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace',
  num: '"Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace',
});

// The root token each role reads.
const TOKEN = Object.freeze({
  mono: '--mono', sans: '--font', data: '--sf-data-face', display: '--sf-display-face',
  subhead: '--sf-subhead-face', body: '--sf-body-face', read: '--dp-face-read', label: '--dp-face-label',
  numeral: '--dp-face-numeral', etch: '--dp-face-etch', code: '--dp-face-code', num: '--dp-face-num',
});

let cache = null;
let watchingRoot = false;

// Wired on first use, never at import. Only the class is watched: a palette is written to the
// root's style on every slider frame and never changes a face.
function watchRoot() {
  if (watchingRoot || typeof MutationObserver !== 'function') return;
  watchingRoot = true;
  new MutationObserver(invalidateCanvasFonts).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

/**
 * Resolved font-family lists for canvas text, keyed by grammar role.
 * The returned strings are complete family lists and drop straight into the font shorthand.
 */
export function canvasFonts() {
  if (cache) return cache;
  if (typeof document === 'undefined' || !document.documentElement) return FALLBACK;
  let cs;
  try { cs = getComputedStyle(document.documentElement); } catch { return FALLBACK; }
  watchRoot();
  cache = Object.freeze(Object.fromEntries(Object.entries(TOKEN).map(([role, name]) => {
    const value = (cs.getPropertyValue(name) || '').trim();
    return [role, value || FALLBACK[role]];
  })));
  return cache;
}

/** Drop the cache; the next canvasFonts() re-reads the tokens. */
export function invalidateCanvasFonts() { cache = null; }

/** The family list for a role, for a caller that builds its own shorthand. */
export function canvasFamily(role = 'mono') {
  const faces = canvasFonts();
  return faces[role] || faces.mono;
}

/**
 * Build a canvas font shorthand that the CSS parser will actually accept.
 * Sizes are clamped to the INSTRUMENT_GRAMMAR §3 floor: "12 px is the floor. Nothing renders below
 * it, ever." Canvas text is text, and a zoom divisor is exactly how a 9px label becomes a 4px one.
 */
export function canvasFont(weight, sizePx, role = 'mono') {
  const family = canvasFamily(role);
  const size = Math.max(12, Number.isFinite(sizePx) ? sizePx : 12);
  const w = weight == null || weight === '' ? '' : `${weight} `;
  return `${w}${size}px ${family}`;
}

/**
 * Same, for a canvas whose transform is already scaled by `zoom`.
 *
 * The floor must be applied to the SIZE THE PLAYER SEES, then divided — not to the divided value.
 * A scaled context draws `size/zoom` at `size` screen pixels, so clamping after the divide would
 * make the label grow with zoom instead of holding still. Getting this backwards is how the star
 * chart ended up asking for `8 / z` px in the first place.
 */
export function canvasFontScaled(weight, screenPx, zoom, role = 'mono') {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const family = canvasFamily(role);
  const size = Math.max(12, Number.isFinite(screenPx) ? screenPx : 12) / z;
  const w = weight == null || weight === '' ? '' : `${weight} `;
  return `${w}${size}px ${family}`;
}

if (typeof document !== 'undefined' && document.fonts && document.fonts.addEventListener) {
  // Web fonts land after first paint; drop the cache so the next redraw uses the real face.
  document.fonts.addEventListener('loadingdone', invalidateCanvasFonts);
}

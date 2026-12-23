// The X-eyed spray smiley: ONE art source, the smiley cell of the Foundry stencil atlas
// (assets/background/foundry-stencils-v1.png). The Foundry floor tags and the Hitch's bold aft-deck
// grin both draw this cell, so the crews' tag and the Hitch's own joke are the same mark.
export const SMILEY_ATLAS_PATH = 'assets/background/foundry-stencils-v1.png';
/** The atlas' glyphs sit in a 4 x 4 grid of 256 x 224 px cells, row-major from the top-left; the smiley is cell 12. */
export const SMILEY_ATLAS_GRID = 4;
export const SMILEY_CELL = 12;
export const SMILEY_BONE = 0xe8e2cc;
const FRINGE_ALPHA = 0.06;

/** The smiley cell as fractions of the atlas, v measured from the top (canvas convention). */
export function smileyCellRect() {
  const col = SMILEY_CELL % SMILEY_ATLAS_GRID;
  const row = Math.floor(SMILEY_CELL / SMILEY_ATLAS_GRID);
  // The mark fills the 208 px square in the middle of its cell.
  return { col, row, u0: (col * 256 + 24) / 1024, v0: (row * 224 + 8) / 1024, size: 208 / 1024 };
}

let atlas = null;
let atlasLoad = null;
const waiting = new Set();

/** The decoded atlas image, or null until it has loaded (or where there is no DOM). */
export function smileyAtlasImage() { return atlas; }

/** Test seam and preload hook: hand the decoded atlas in directly. */
export function setSmileyAtlasImage(image) {
  atlas = image || null;
  if (atlas) for (const fn of [...waiting]) { waiting.delete(fn); fn(); }
}

/** Start decoding the atlas once. `onReady` runs when it is drawable (immediately if it already is). */
export function whenSmileyAtlasReady(onReady) {
  if (atlas) { onReady(); return; }
  waiting.add(onReady);
  if (atlasLoad || typeof Image === 'undefined') return;
  atlasLoad = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = SMILEY_ATLAS_PATH;
  }).then((img) => { if (img) setSmileyAtlasImage(img); });
}

function hexCss(hex) { return `#${(hex >>> 0).toString(16).padStart(6, '0')}`; }

/** Draw the smiley centred at (cx, cy), `diameter` px across, tinted `tint`, with a faint overspray fringe. */
export function drawSmileyCell(ctx, cx, cy, diameter, tint = SMILEY_BONE) {
  if (!atlas) return false;
  const cell = smileyCellRect();
  const sw = (atlas.naturalWidth || atlas.width) * cell.size;
  const sh = (atlas.naturalHeight || atlas.height) * cell.size;
  const sx = (atlas.naturalWidth || atlas.width) * cell.u0;
  const sy = (atlas.naturalHeight || atlas.height) * cell.v0;
  const d = Math.max(2, Math.round(diameter));
  const ink = document.createElement('canvas');
  ink.width = d; ink.height = d;
  const ictx = ink.getContext('2d');
  ictx.drawImage(atlas, sx, sy, sw, sh, 0, 0, d, d);
  ictx.globalCompositeOperation = 'source-in';
  ictx.fillStyle = hexCss(tint);
  ictx.fillRect(0, 0, d, d);
  const x = cx - d / 2, y = cy - d / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowColor = hexCss(tint);
  ctx.shadowBlur = d * 0.05;
  ctx.globalAlpha = FRINGE_ALPHA;
  ctx.drawImage(ink, x, y, d, d);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  ctx.drawImage(ink, x, y, d, d);
  ctx.restore();
  return true;
}

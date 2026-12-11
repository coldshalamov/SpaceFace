// The kit's layout primitives: stack, row, grid, panel. Geometry only — no surface, no text
// styling. Each root carries data-k-layout (the kit check reads it), data-k-gap and the HUD
// insets frameInsets currently publishes, as CSS variables styles/kit.css spends. Sizes are
// rem × the UI-scale setting (--ui-scale); nothing here positions content at fixed pixels.
// Styles: styles/kit.css ("Layout primitives" block). Tests: test/kit-layout.test.mjs.
import { getFrameInsets } from '../../core/frameInsets.js';

export const LAYOUT_GAPS = Object.freeze(['sm', 'md', 'lg']);

const isNode = (v) => v != null && typeof v === 'object' && typeof v.appendChild === 'function';

function appendAll(root, children, doc) {
  for (const child of children || []) {
    if (child == null || child === false) continue;
    if (isNode(child)) root.appendChild(child);
    else {
      const span = doc.createElement('span');
      span.textContent = String(child);
      root.appendChild(span);
    }
  }
}

function checkGap(gap) {
  if (!LAYOUT_GAPS.includes(gap)) throw new RangeError(`Invalid layout gap: ${gap}`);
}

/**
 * Write the HUD bands frameInsets currently publishes onto a root, as viewport-length CSS
 * variables (--k-hud-top/bottom in dvh, --k-hud-left/right in vw — insets are fractions of
 * the viewport, frameInsets.js). Builders call this at build time; a screen that mounts
 * before the HUD settles can call it again. Panel's CSS spends the variables as padding.
 */
export function applyHudInsets(root) {
  const style = root?.style;
  if (!style || typeof style.setProperty !== 'function') return root;
  const { top, right, bottom, left } = getFrameInsets();
  const pct = (v) => `${Number((Number(v) * 100).toFixed(3))}`;
  style.setProperty('--k-hud-top', `${pct(top)}dvh`);
  style.setProperty('--k-hud-bottom', `${pct(bottom)}dvh`);
  style.setProperty('--k-hud-left', `${pct(left)}vw`);
  style.setProperty('--k-hud-right', `${pct(right)}vw`);
  return root;
}

function base(kind, { gap, scroll = false, doc }) {
  const root = doc.createElement('div');
  root.setAttribute('data-k-layout', kind);
  root.setAttribute('data-k-gap', gap);
  if (scroll) root.setAttribute('data-k-scroll', '');
  applyHudInsets(root);
  return root;
}

/** A vertical stack. Children shrink instead of spilling; `scroll: true` makes this the one
 *  region that scrolls when the stack outgrows its parent. */
export function stack(children = [], { gap = 'md', scroll = false, doc = globalThis.document } = {}) {
  checkGap(gap);
  const root = base('stack', { gap, scroll, doc });
  appendAll(root, children, doc);
  return root;
}

/** A horizontal row that always wraps: at a phone width the items take lines, never a
 *  wider-than-parent row. */
export function row(children = [], { gap = 'md', doc = globalThis.document } = {}) {
  checkGap(gap);
  const root = base('row', { gap, doc });
  appendAll(root, children, doc);
  return root;
}

/** A wrapping grid. Columns are auto-fit tracks of at least `minColumn` rem (scaled by the
 *  UI-scale setting) and never wider than the grid itself, so at 360 px the grid is one
 *  column and at 1280 px it is as many columns as fit — by construction, not by breakpoint. */
export function grid(children = [], { gap = 'md', minColumn = 14, doc = globalThis.document } = {}) {
  checkGap(gap);
  if (!Number.isFinite(minColumn) || minColumn <= 0) throw new RangeError(`Invalid grid minColumn: ${minColumn}`);
  const root = base('grid', { gap, doc });
  root.style.setProperty('--k-grid-min', `calc(${minColumn}rem * var(--ui-scale, 1))`);
  appendAll(root, children, doc);
  return root;
}

/** The bounded surface a screen builds inside. Panel spends the HUD insets frameInsets
 *  publishes as padding, and scrolls rather than spilling when its content outgrows it.
 *  Not the legacy `.k-panel` screen grid (hang + stage) in styles/kit.css. */
export function panel(children = [], { gap = 'md', doc = globalThis.document } = {}) {
  checkGap(gap);
  const root = base('panel', { gap, doc });
  appendAll(root, children, doc);
  return root;
}

/**
 * Text that may clamp, with the full text always one step away: the title carries it on
 * hover, focus expands the clamp (.k-clamp:focus in styles/kit.css), and the ellipsis marks
 * the clamp itself. A truncated label with neither path is the defect this prevents.
 */
export function clampText(text, { lines = 1, doc = globalThis.document } = {}) {
  if (!Number.isInteger(lines) || lines < 1) throw new RangeError(`Invalid clamp line count: ${lines}`);
  const el = doc.createElement('span');
  el.className = 'k-clamp';
  el.textContent = text == null ? '' : String(text);
  el.title = el.textContent;
  el.tabIndex = 0;
  el.setAttribute('data-k-clamp', String(lines));
  el.style.setProperty('--k-clamp-lines', String(lines));
  return el;
}

// The brief names the primitives Stack/Row/Grid/Panel; the kit's factories are lowercase
// (card, pill, words). Both names are the one function.
export { stack as Stack, row as Row, grid as Grid, panel as Panel };

// The one owner of the Text scale setting (Access tab: "Text scale", and "Large text" at 130%).
//
// The kit's type tokens (--dp-fs-*) already multiply by --sf-text-scale, but the screen layouts set
// their own fixed sizes (about 1,800 `font-size: Npx` / `clamp(...)` declarations across ~40 layout
// sheets), so turning the setting up grew almost nothing outside the flight cluster. Rather than
// edit every layout, this owner rewrites each fixed text size in the loaded stylesheets once into
//   max(min(V, 12px), calc(V * var(--sf-text-scale, 1)))
// which is exactly V at 100%, grows with the setting, never shrinks text below 12px (or below its
// own size when it was already smaller), and keeps the declaration's !important. Sheets injected
// later (screens build their styles on first open) are caught by one MutationObserver.
//
// Left alone on purpose:
// - values that read a variable (the kit tokens and the flight cluster already scale; an unknown
//   variable may too, and scaling twice would overshoot);
// - em / % / ex / ch / lh sizes, which follow a parent that is already scaled;
// - keywords and zero (hidden text);
// - SVG text in dials, maps and charts: its placement is computed from its size, so growing it
//   would print labels over each other. Those drawings scale as pictures with the UI scale.
//
// Nothing is installed until a player picks a scale other than 100%, so the default game never
// runs this path.

const SCALE = 'var(--sf-text-scale, 1)';
const LENGTH = /\d(?:px|rem|pt|vw|vh|vmin|vmax|dvh|svh|lvh|dvw|svw|lvw|cqw|cqh|cqi|cqb|cqmin|cqmax)\b/i;
const RELATIVE = /(?:^|[^a-z])(?:\d*\.)?\d+(?:em|ex|ch|lh|rlh|cap|ic)\b|%/i;
const SVG_TEXT = /\bsvg\b|(?:^|[\s>+~,(])(?:text|tspan|textPath)(?=$|[\s>+~,.:#[)])/i;

/** The scaled form of one font-size value, or null when this owner must leave it alone. */
export function scaledFontSize(value) {
  const v = String(value || '').trim();
  if (!v || v.includes(SCALE) || /var\(/i.test(v)) return null;
  if (!LENGTH.test(v) || RELATIVE.test(v)) return null;
  if (/^0+(?:\.0+)?(?:px|rem|pt)?$/i.test(v)) return null;
  return `max(min(${v}, 12px), calc(${v} * ${SCALE}))`;
}

const done = new WeakSet();

function rewriteRules(rules) {
  let n = 0;
  for (const rule of rules) {
    const style = rule && rule.style;
    if (style && typeof style.getPropertyValue === 'function') {
      const selector = String(rule.selectorText || '');
      const value = style.getPropertyValue('font-size');
      const scaled = value && !SVG_TEXT.test(selector) ? scaledFontSize(value) : null;
      if (scaled) {
        style.setProperty('font-size', scaled, style.getPropertyPriority('font-size'));
        n += 1;
      }
    }
    let inner = null;
    try { inner = rule && rule.cssRules; } catch (_) { inner = null; }
    if (inner && inner.length) n += rewriteRules(inner);
  }
  return n;
}

/** Rewrite every stylesheet in `doc` not seen before. Returns how many sizes now follow the scale. */
export function scaleDocumentStylesheets(doc) {
  let n = 0;
  const sheets = doc && doc.styleSheets ? doc.styleSheets : [];
  for (const sheet of sheets) {
    if (!sheet || done.has(sheet)) continue;
    let rules = null;
    try { rules = sheet.cssRules; } catch (_) { continue; } // cross-origin or not loaded yet: next pass
    if (!rules) continue;
    done.add(sheet);
    n += rewriteRules(rules);
  }
  return n;
}

const installed = new WeakSet();

/** Called by applyTextScaleFromSettings. Installs on the first scale other than 100%; after that a
 *  rewritten sheet renders exactly as authored at 100%, so a player turning it back down needs nothing. */
export function syncTextScaleOwner(scale, doc = globalThis.document) {
  if (!doc || installed.has(doc)) return;
  if (!(Number.isFinite(scale) && Math.abs(scale - 1) > 1e-6)) return;
  installed.add(doc);
  scaleDocumentStylesheets(doc);
  const View = doc.defaultView;
  if (!View || typeof View.MutationObserver !== 'function') return;
  let queued = false;
  const pass = () => { queued = false; scaleDocumentStylesheets(doc); };
  const queue = () => {
    if (queued) return;
    queued = true;
    if (typeof View.queueMicrotask === 'function') View.queueMicrotask(pass); else Promise.resolve().then(pass);
  };
  // A new <style> or <link>, or a style element whose text a screen replaced (that makes a new sheet).
  // Only the head: every screen puts its sheet there, and watching the body would wake on every
  // number the HUD rewrites each frame.
  const head = doc.head || doc.documentElement;
  new View.MutationObserver(queue).observe(head, { childList: true, subtree: true, characterData: true });
  // A <link> sheet has no rules until it loads.
  doc.addEventListener('load', (e) => { if (e.target && e.target.tagName === 'LINK') queue(); }, true);
}

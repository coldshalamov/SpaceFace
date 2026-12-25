// effectRuntime.js — shared, view-only helpers for the command-deck effect layer.
// See design/revamp/COMMAND_DECK_EFFECTS_AND_GAMEPLAY_BIBLE.md §6 (dependency policy).
//
// Rules this module encodes so every effect obeys them by construction:
//   - No sim import, no THREE, no gameState mutation. Effects READ state and render; that is all.
//   - Deterministic: Math.random / performance.now / Date.now are forbidden across the effect layer
//     (the check greps for them).
//   - No frame loops: every effect here animates with CSS only, so a hidden screen costs nothing.
//   - Palette tokens only, no raw hex: effects colour themselves through CSS custom properties.
//   - Reduced motion: prefersReducedMotion() mirrors accessibility.js (html.sf-reduce-motion) with a
//     matchMedia fallback and an explicit opts override.
// Every helper reads globals LAZILY (never at module scope) so `import` never touches the DOM — that
// is what makes the modules import-safe in Node (scripts/check-ui-effects.mjs proves it).

// Semantic "kind" → token. Effects that take a { kind } (ripple/beam/gauge/morph) map it here so a
// caller says what a thing MEANS ('danger', 'trade') and the palette decides the colour.
export const KIND_TOKEN = Object.freeze({
  info: '--accent', scan: '--accent', nav: '--accent', route: '--accent',
  good: '--good', trade: '--good', friendly: '--good', profit: '--good',
  warn: '--warn', heat: '--warn', caution: '--warn',
  danger: '--danger', hostile: '--danger', loss: '--danger',
  story: '--accent-3', anomaly: '--accent-3', signal: '--accent-3',
  cargo: '--accent-2', power: '--accent-2',
});

/** Map a semantic kind to its palette token name (defaults to --accent). */
export function tokenForKind(kind) {
  return (kind && KIND_TOKEN[kind]) || '--accent';
}

/**
 * True when vestibular motion should be suppressed. Order of truth:
 *   1. explicit opts.motionReduce (a caller passing state.settings.video.motionReduce)
 *   2. html.sf-reduce-motion (the blanket accessibility.js toggles — the canonical signal)
 * Read lazily; safe with no DOM.
 */
export function prefersReducedMotion(opts) {
  if (opts && typeof opts.motionReduce === 'boolean') return opts.motionReduce;
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList
      && document.documentElement.classList.contains('sf-reduce-motion')) {
    return true;
  }
  return false;
}

/**
 * Idempotent scoped <style> injection (mirrors uiRoot.injectHudCss). Call from INSIDE a factory (lazy)
 * — never at module scope. Inject-once-and-leave: the tag is NEVER removed on dispose(). Token-only
 * static CSS at rest costs nothing, and refcounting a shared <style> across instances is a bug farm.
 */
export function ensureFxCss(id, css) {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Create an SVG element with attributes (guarded — call inside a factory). */
export function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  return el;
}


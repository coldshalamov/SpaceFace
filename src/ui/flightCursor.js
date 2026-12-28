import { watchPalette } from './accessibility.js';

// Ordinary mouse flight uses the platform cursor. Its visibility and position must not
// depend on a sim input flag, a remembered mouse event, focus bookkeeping or a drawn frame.
export function flightCursorMode(state, flightVisible, centeredSightVisible) {
  if (!flightVisible) return 'ui';
  return state?.input?.autoFire && centeredSightVisible ? 'stick' : 'mouse';
}

export function nativeFlightCursorCss({ lamp, hot, outline }) {
  const escape = value => String(value).replace(/[&"<>]/g, c => ({
    '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;',
  }[c]));
  // The living pointer's bright centre (src/render/livingPointer.js) on its own: what the pointer is before
  // the swarm is up, so the hand-over between the two never moves or changes shape. A dark keyline keeps
  // it legible over bright hulls. Colours come from the live Deckplate palette.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">'
    + `<circle cx="24" cy="24" r="4.2" fill="${escape(outline)}"/>`
    + `<circle cx="24" cy="24" r="3" fill="${escape(lamp)}"/>`
    + `<circle cx="24" cy="24" r="1.9" fill="${escape(hot)}"/></svg>`;
  return `body.sf-flight-pointer, body.sf-flight-pointer * {
    cursor: url("data:image/svg+xml,${encodeURIComponent(svg)}") 24 24, crosshair !important;
  }
  body.sf-flight-pointer.sf-flight-pointer-world, body.sf-flight-pointer.sf-flight-pointer-world * { cursor: none !important; }`;
}

export function installNativeFlightCursor(doc) {
  const style = doc.createElement('style');
  const sheet = doc.getElementById?.('sf-deckplate-style');
  let destroyed = false, root, unwatch, previous, pending = false;
  // Palette writers can change several tokens in the same settings pass.
  function paletteChanged() {
    if (pending || destroyed) return;
    pending = true;
    queueMicrotask(() => { pending = false; refresh(); });
  }
  function sheetLoaded() { previous = null; paletteChanged(); }
  const refresh = () => {
    if (destroyed) return;
    if (root !== doc.documentElement) {
      unwatch?.();
      root = doc.documentElement;
      unwatch = watchPalette(root, paletteChanged);
      previous = null;
    }
    // Settings changes include audio, controls and HUD size. Inspect the
    // Deckplate palette selectors and any inline overrides without forcing
    // the browser to restyle the document for these unrelated changes.
    const inputs = [root.classList?.contains('sf-high-contrast'), root.classList?.contains('sf-forced-colors'),
      root.style?.getPropertyValue?.('--dp-lamp'), root.style?.getPropertyValue?.('--dp-lamp-hot'),
      root.style?.getPropertyValue?.('--dp-void')];
    if (previous && inputs.every((value, i) => value === previous[i])) return;
    const palette = doc.defaultView.getComputedStyle(root);
    const lamp = palette.getPropertyValue('--dp-lamp').trim();
    const hot = palette.getPropertyValue('--dp-lamp-hot').trim();
    const outline = palette.getPropertyValue('--dp-void').trim();
    previous = lamp && hot && outline ? inputs : null;
    const css = nativeFlightCursorCss({ lamp, hot, outline });
    if (style.textContent !== css) style.textContent = css;
  };
  sheet?.addEventListener?.('load', sheetLoaded);
  refresh();
  doc.head.appendChild(style);
  return { refresh, destroy() {
    destroyed = true;
    unwatch?.();
    sheet?.removeEventListener?.('load', sheetLoaded);
    style.remove();
  } };
}

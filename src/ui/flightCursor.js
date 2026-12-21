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
  // The world pointer's own silhouette (src/render/freePointer.js: four ring arcs, four quarter
  // ticks, a centre point) at the same size, so the hand-over between the two never changes shape.
  // A dark keyline keeps it legible over bright hulls. Colours come from the live Deckplate palette.
  const shape = '<path d="M70.2 39A23 23 0 0 1 70.2 61M61 70.2A23 23 0 0 1 39 70.2'
    + 'M29.8 61A23 23 0 0 1 29.8 39M39 29.8A23 23 0 0 1 61 29.8"/>'
    + '<path d="M50 8V17M50 83V92M8 50H17M83 50H92"/>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 100 100">'
    + `<g fill="none" stroke="${escape(outline)}" stroke-width="10" stroke-linecap="round">${shape}</g>`
    + `<g fill="none" stroke="${escape(lamp)}" stroke-width="4" stroke-linecap="round">${shape}</g>`
    + `<circle cx="50" cy="50" r="7" fill="${escape(outline)}"/>`
    + `<circle cx="50" cy="50" r="4" fill="${escape(hot)}"/></svg>`;
  return `body.sf-flight-pointer, body.sf-flight-pointer * {
    cursor: url("data:image/svg+xml,${encodeURIComponent(svg)}") 24 24, crosshair !important;
  }
  body.sf-flight-pointer.sf-flight-pointer-world, body.sf-flight-pointer.sf-flight-pointer-world * { cursor: none !important; }`;
}

export function installNativeFlightCursor(doc) {
  const style = doc.createElement('style');
  let destroyed = false;
  const refresh = () => {
    if (destroyed) return;
    const palette = doc.defaultView.getComputedStyle(doc.documentElement);
    style.textContent = nativeFlightCursorCss({
      lamp: palette.getPropertyValue('--dp-lamp').trim(),
      hot: palette.getPropertyValue('--dp-lamp-hot').trim(),
      outline: palette.getPropertyValue('--dp-void').trim(),
    });
  };
  refresh();
  doc.head.appendChild(style);
  return { refresh, destroy() { destroyed = true; style.remove(); } };
}

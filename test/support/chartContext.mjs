// Test-only chart 2D canvas context adapter (moved out of src/ui/chart/chartScreen.js).
// Real browser 2D contexts provide every CanvasRenderingContext2D method directly;
// headless fixtures that supply a partial recording stub wrap their context factory here.

const CHART_CONTEXT_METHODS = Object.freeze([
  'save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'ellipse', 'rect', 'stroke', 'fill',
  'fillRect', 'clearRect', 'strokeRect', 'setLineDash', 'translate', 'rotate', 'scale', 'clip', 'fillText',
  'strokeText', 'drawImage', 'setTransform',
]);

const safeContexts = new WeakMap();

export function safeChartContext(g) {
  if (!g || typeof g !== 'object') return g;
  if (CHART_CONTEXT_METHODS.every((name) => typeof g[name] === 'function')
    && typeof g.measureText === 'function'
    && typeof g.createLinearGradient === 'function'
    && typeof g.createRadialGradient === 'function') return g;
  let wrapped = safeContexts.get(g);
  if (wrapped) return wrapped;
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  wrapped = new Proxy(g, {
    get(target, prop) {
      const value = target[prop];
      if (value !== undefined) return typeof value === 'function' ? value.bind(target) : value;
      if (prop === 'measureText') return (text) => ({ width: String(text || '').length * 7 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
      if (typeof prop === 'string' && CHART_CONTEXT_METHODS.includes(prop)) return noop;
      return value;
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  safeContexts.set(g, wrapped);
  return wrapped;
}
